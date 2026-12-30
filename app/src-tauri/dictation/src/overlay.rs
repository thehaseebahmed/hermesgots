//! Where a press on the hold overlay's card lands, and what a corner drag makes of its size and
//! place. Pure, so the rules are tested off a Mac; `src/mac.rs` hears the mouse and
//! `src/dictation.rs` moves the window. What each look was left at, and the file that keeps it, are
//! here too.

use serde::{Deserialize, Serialize};

use crate::settings::Look;

/// The overlay page's size in CSS pixels: room for the Dune view, which the compact bar sits at the
/// foot of. It is drawn at a zoom, so the window is the page times the zoom, in points.
pub const PAGE_WIDTH: f64 = 640.0;
pub const PAGE_HEIGHT: f64 = 240.0;
/// The page's own inset around the card, in CSS pixels (`p-4` in `hold-overlay-view.tsx`).
pub const PAGE_INSET: f64 = 16.0;
/// The zoom a look starts at, before it is resized.
pub const START_ZOOM: f64 = 0.375;
/// How far a card can fade: past this its words stand on nothing.
pub const MAX_TRANSPARENCY: f64 = 0.8;

/// How one look is drawn: its page's zoom, and how much of what is behind shows through its card.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Frame {
    pub zoom: f64,
    pub transparency: f64,
}

impl Default for Frame {
    fn default() -> Self {
        Self {
            zoom: START_ZOOM,
            transparency: 0.0,
        }
    }
}

impl Frame {
    /// The frame held inside what a look can be.
    pub fn held(self) -> Self {
        Self {
            zoom: self.zoom.clamp(MIN_ZOOM, MAX_ZOOM),
            transparency: self.transparency.clamp(0.0, MAX_TRANSPARENCY),
        }
    }

    /// The window's size in points.
    pub fn size(self) -> (f64, f64) {
        (PAGE_WIDTH * self.zoom, PAGE_HEIGHT * self.zoom)
    }

    /// The window's top left for a card whose bottom centre stands at `anchor`. Every card the page
    /// draws stands at the same place on it, so the anchor holds through a resize or another look.
    pub fn origin(self, anchor: (f64, f64)) -> (f64, f64) {
        (
            anchor.0 - PAGE_WIDTH / 2.0 * self.zoom,
            anchor.1 - (PAGE_HEIGHT - PAGE_INSET) * self.zoom,
        )
    }
}

/// Each look's own frame.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Frames {
    pub dune: Frame,
    pub compact: Frame,
}

impl Frames {
    pub fn of(&self, look: Look) -> Frame {
        match look {
            Look::Dune => self.dune,
            Look::Compact => self.compact,
        }
    }

    pub fn set(&mut self, look: Look, frame: Frame) {
        match look {
            Look::Dune => self.dune = frame.held(),
            Look::Compact => self.compact = frame.held(),
        }
    }
}

/// Where the person left the card, by its bottom centre in points, and each look's frame. No place
/// until it is first dragged.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize)]
pub struct Placement {
    pub anchor: Option<(f64, f64)>,
    pub frames: Frames,
}

impl Placement {
    /// What the file says. One written before each look had its own frame holds the window's top left
    /// and a zoom both looks shared, which both keep.
    pub fn parse(bytes: &[u8]) -> Self {
        #[derive(Deserialize)]
        struct Saved {
            anchor: Option<(f64, f64)>,
            frames: Option<Frames>,
            x: Option<f64>,
            y: Option<f64>,
            zoom: Option<f64>,
        }
        let Ok(saved) = serde_json::from_slice::<Saved>(bytes) else {
            return Self::default();
        };
        let shared = Frame {
            zoom: saved.zoom.unwrap_or(START_ZOOM),
            ..Frame::default()
        }
        .held();
        let frames = saved.frames.unwrap_or(Frames {
            dune: shared,
            compact: shared,
        });
        let left = saved.x.zip(saved.y).map(|(x, y)| {
            let (dx, dy) = shared.origin((0.0, 0.0));
            (x - dx, y - dy)
        });
        Self {
            anchor: saved.anchor.or(left),
            frames: Frames {
                dune: frames.dune.held(),
                compact: frames.compact.held(),
            },
        }
    }
}

/// The card, in global points from the top left of the main display, or in the page's CSS pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Card {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// How far in from a corner of the card a press resizes it rather than moving it.
pub const CORNER: f64 = 14.0;
/// How small and large a corner can make the overlay, as the page's zoom.
pub const MIN_ZOOM: f64 = 0.25;
pub const MAX_ZOOM: f64 = 1.0;

/// A press on the card and the moves after it: a move, or a resize from a corner.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Drag {
    Move,
    /// `side` is -1 for a left corner and 1 for a right one, `rise` -1 for a top corner and 1 for a
    /// bottom one, so moving away from the card, either way, grows it.
    Resize {
        side: f64,
        rise: f64,
    },
}

/// What a press at (`x`, `y`) on `card` is: a resize near a corner, a move elsewhere on it, or
/// nothing off it.
pub fn drag_at(card: Card, x: f64, y: f64) -> Option<Drag> {
    let inside =
        x >= card.x && x <= card.x + card.width && y >= card.y && y <= card.y + card.height;
    if !inside {
        return None;
    }
    let left = x - card.x < CORNER;
    let right = card.x + card.width - x < CORNER;
    let top = y - card.y < CORNER;
    let bottom = card.y + card.height - y < CORNER;
    if !(left || right) || !(top || bottom) {
        return Some(Drag::Move);
    }
    Some(Drag::Resize {
        side: if left { -1.0 } else { 1.0 },
        rise: if top { -1.0 } else { 1.0 },
    })
}

/// The zoom after a corner moved (`dx`, `dy`) points, for a card `width` × `height` on screen. The
/// card grows about its bottom centre, so across, its width changes by twice the move, and up or
/// down, its height by the move; whichever way the corner went further, as a share of the card,
/// sets the new zoom, held between the smallest and largest.
pub fn zoom_after(zoom: f64, width: f64, height: f64, drag: (f64, f64), dx: f64, dy: f64) -> f64 {
    let (side, rise) = drag;
    let across = 2.0 * side * dx / width.max(1.0);
    let up_down = rise * dy / height.max(1.0);
    let grow = if across.abs() >= up_down.abs() {
        across
    } else {
        up_down
    };
    (zoom * (1.0 + grow)).clamp(MIN_ZOOM, MAX_ZOOM)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CARD: Card = Card {
        x: 100.0,
        y: 50.0,
        width: 200.0,
        height: 80.0,
    };

    #[test]
    fn a_press_off_the_card_is_the_apps() {
        assert_eq!(drag_at(CARD, 99.0, 60.0), None);
        assert_eq!(drag_at(CARD, 150.0, 131.0), None);
    }

    #[test]
    fn a_press_on_the_card_moves_it_and_a_corner_resizes_it() {
        assert_eq!(drag_at(CARD, 200.0, 90.0), Some(Drag::Move));
        assert_eq!(
            drag_at(CARD, 200.0, 52.0),
            Some(Drag::Move),
            "an edge alone moves"
        );
        assert_eq!(
            drag_at(CARD, 104.0, 126.0),
            Some(Drag::Resize {
                side: -1.0,
                rise: 1.0
            })
        );
        assert_eq!(
            drag_at(CARD, 296.0, 54.0),
            Some(Drag::Resize {
                side: 1.0,
                rise: -1.0
            })
        );
    }

    #[test]
    fn a_corner_moved_outward_grows_the_card_and_inward_shrinks_it() {
        // A right corner 50 pt out: a 200 pt card is 300 pt, so the zoom is half as much again.
        assert!((zoom_after(0.4, 200.0, 80.0, (1.0, 1.0), 50.0, 0.0) - 0.6).abs() < 1e-9);
        // The same move on a left corner shrinks it, as far as the smallest.
        assert_eq!(
            zoom_after(0.4, 200.0, 80.0, (-1.0, 1.0), 50.0, 0.0),
            MIN_ZOOM
        );
        assert_eq!(
            zoom_after(0.9, 200.0, 80.0, (1.0, 1.0), 500.0, 0.0),
            MAX_ZOOM
        );
    }

    #[test]
    fn a_corner_moved_straight_up_or_down_resizes_too() {
        // A top corner 40 pt up on an 80 pt card: half as much again.
        assert!((zoom_after(0.4, 200.0, 80.0, (1.0, -1.0), 0.0, -40.0) - 0.6).abs() < 1e-9);
        // A bottom corner pulled down grows it; pushed up shrinks it.
        assert!(zoom_after(0.4, 200.0, 80.0, (-1.0, 1.0), 0.0, 20.0) > 0.4);
        assert!(zoom_after(0.4, 200.0, 80.0, (-1.0, 1.0), 0.0, -20.0) < 0.4);
    }

    #[test]
    fn a_resize_and_another_look_keep_the_cards_bottom_centre() {
        let anchor = (740.0, 884.0);
        for zoom in [0.25, 0.375, 1.0] {
            let frame = Frame {
                zoom,
                ..Frame::default()
            };
            let (x, y) = frame.origin(anchor);
            // The card stands 16 px off the foot of the 640 x 240 page, in its middle.
            assert!((x + 320.0 * zoom - anchor.0).abs() < 1e-9);
            assert!((y + 224.0 * zoom - anchor.1).abs() < 1e-9);
        }
    }

    #[test]
    fn a_file_from_before_each_look_had_its_own_size_gives_both_its_zoom_and_keeps_the_place() {
        let kept = Placement::parse(br#"{"x":500.0,"y":800.0,"zoom":0.5}"#);
        assert_eq!(kept.frames.dune.zoom, 0.5);
        assert_eq!(kept.frames.compact.zoom, 0.5);
        let anchor = kept.anchor.expect("a dragged overlay keeps its place");
        assert_eq!(kept.frames.dune.origin(anchor), (500.0, 800.0));
        // One never dragged has a zoom and no place.
        assert_eq!(
            Placement::parse(br#"{"x":null,"y":null,"zoom":0.5}"#).anchor,
            None
        );
    }

    #[test]
    fn each_look_keeps_its_own_frame_through_the_file() {
        let mut placement = Placement {
            anchor: Some((10.0, 20.0)),
            ..Placement::default()
        };
        placement.frames.set(
            Look::Compact,
            Frame {
                zoom: 7.0,
                transparency: 0.3,
            },
        );
        let read = Placement::parse(&serde_json::to_vec(&placement).unwrap());
        assert_eq!(read, placement);
        assert_eq!(read.frames.of(Look::Dune), Frame::default());
        assert_eq!(
            read.frames.of(Look::Compact),
            Frame {
                zoom: MAX_ZOOM,
                transparency: 0.3
            },
            "a size past the largest is held at it"
        );
        assert_eq!(Placement::parse(b"not json"), Placement::default());
    }
}
