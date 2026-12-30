//! The greedy Token-and-Duration Transducer loop from the model card, as the phone's `TdtDecoder.kt`
//! runs it: each step asks the joint network for a token and a duration in encoder frames, emits a
//! non-blank token, moves the predictor state and advances the frame. No end token: the window ends at
//! its last valid frame or after 3,750 steps.

pub const BLANK: u32 = 8192;
pub const TOKENS: usize = 8193;
pub const DURATIONS: usize = 5;
pub const DIM: usize = 640;
pub const MAX_STEPS: usize = 3750;
pub const MAX_RUN_WITHOUT_ADVANCE: usize = 10;

/// The two networks the loop steps through. Each writes into a buffer the loop keeps for the whole
/// window, since a window takes hundreds of steps.
pub trait Model {
    /// Feeds `token` into the predictor with the current h/c state, updating h/c and `dec_out`.
    fn predict(
        &mut self,
        token: u32,
        h: &mut [f32],
        c: &mut [f32],
        dec_out: &mut [f32],
    ) -> Result<(), String>;
    /// Writes the 8,198 logits for one encoder frame (DIM floats) and one dec_out row.
    fn joint(&mut self, frame: &[f32], dec_out: &[f32], logits: &mut [f32]) -> Result<(), String>;
}

/// The first index of the largest value; a NaN stops the search where the phone's does.
fn argmax(values: &[f32]) -> usize {
    let mut best = 0;
    for index in 1..values.len() {
        let max = values[best];
        if max.is_nan() {
            break;
        }
        let value = values[index];
        if value.is_nan() || value > max {
            best = index;
        }
    }
    best
}

pub fn decode(enc: &[f32], frames: usize, model: &mut dyn Model) -> Result<Vec<u32>, String> {
    let mut ids = Vec::new();
    let mut h = vec![0.0; DIM * 2];
    let mut c = vec![0.0; DIM * 2];
    let mut dec_out = vec![0.0; DIM];
    let mut logits = vec![0.0; TOKENS + DURATIONS];
    model.predict(BLANK, &mut h, &mut c, &mut dec_out)?;
    let (mut frame, mut steps, mut run) = (0, 0, 0);
    while frame < frames && steps < MAX_STEPS {
        steps += 1;
        model.joint(&enc[frame * DIM..(frame + 1) * DIM], &dec_out, &mut logits)?;
        let token = argmax(&logits[..TOKENS]) as u32;
        let mut duration = argmax(&logits[TOKENS..TOKENS + DURATIONS]);
        if token == BLANK && duration == 0 {
            duration = 1;
        }
        if token != BLANK {
            ids.push(token);
            model.predict(token, &mut h, &mut c, &mut dec_out)?;
        }
        if duration == 0 {
            run += 1;
            if run >= MAX_RUN_WITHOUT_ADVANCE {
                duration = 1;
            }
        }
        if duration > 0 {
            run = 0;
        }
        frame += duration;
    }
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Answers a scripted token and duration per step, the way `TdtDecoderTest` scripts the phone's.
    struct Script {
        steps: Vec<(u32, usize)>,
        at: usize,
        predicted: Vec<u32>,
    }

    impl Model for Script {
        fn predict(
            &mut self,
            token: u32,
            _h: &mut [f32],
            _c: &mut [f32],
            _dec_out: &mut [f32],
        ) -> Result<(), String> {
            self.predicted.push(token);
            Ok(())
        }

        fn joint(
            &mut self,
            _frame: &[f32],
            _dec_out: &[f32],
            logits: &mut [f32],
        ) -> Result<(), String> {
            let (token, duration) = self.steps.get(self.at).copied().unwrap_or((BLANK, 1));
            self.at += 1;
            logits.fill(0.0);
            logits[token as usize] = 1.0;
            logits[TOKENS + duration] = 1.0;
            Ok(())
        }
    }

    #[test]
    fn emits_tokens_and_moves_by_their_durations() {
        let mut model = Script {
            steps: vec![(5, 0), (6, 2), (BLANK, 1)],
            at: 0,
            predicted: vec![],
        };
        let enc = vec![0.0; DIM * 3];
        let ids = decode(&enc, 3, &mut model).unwrap();
        assert_eq!(ids, vec![5, 6]);
        assert_eq!(model.predicted, vec![BLANK, 5, 6]);
    }

    #[test]
    fn a_token_that_never_advances_is_moved_on() {
        let mut model = Script {
            steps: vec![(7, 0); 40],
            at: 0,
            predicted: vec![],
        };
        let enc = vec![0.0; DIM * 2];
        let ids = decode(&enc, 2, &mut model).unwrap();
        assert_eq!(ids.len(), MAX_RUN_WITHOUT_ADVANCE * 2);
    }
}
