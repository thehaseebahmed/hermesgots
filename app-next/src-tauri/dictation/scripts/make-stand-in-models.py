"""Writes stand-in graphs with Fluid Speech Pro's own signatures, inputs and outputs, for
`tests/litert_pipeline.rs`: the mel graph passes audio through as features, the encoder passes three
frames on, and the joint emits the token each frame carries in its first value.

    python3 scripts/make-stand-in-models.py <folder>   # needs tensorflow-cpu
"""
import sys, tensorflow as tf
out = sys.argv[1]
D, T, DUR = 640, 8193, 5

class Mel(tf.Module):
    @tf.function(input_signature=[tf.TensorSpec([320000], tf.float32, name="audio"), tf.TensorSpec([1], tf.int32, name="n_valid")])
    def serving_default(self, audio, n_valid):
        feats = tf.reshape(audio[:6400], [10, D])
        return {"features": feats, "mel_mask": tf.ones([10]) * tf.cast(n_valid[0] > 0, tf.float32), "frame_mask": tf.ones([3])}

class Enc(tf.Module):
    @tf.function(input_signature=[tf.TensorSpec([10, D], tf.float32, name="features"), tf.TensorSpec([10], tf.float32, name="mel_mask")])
    def serving_default(self, features, mel_mask):
        return {"enc": features[:3] * tf.reshape(mel_mask[:3], [3, 1])}

class Dec(tf.Module):
    @tf.function(input_signature=[tf.TensorSpec([1], tf.int32, name="token"), tf.TensorSpec([1, 2*D], tf.float32, name="h"), tf.TensorSpec([1, 2*D], tf.float32, name="c")])
    def predict(self, token, h, c):
        dec = tf.concat([tf.cast(token, tf.float32), tf.zeros([D-1])], 0)
        return {"dec_out": dec, "h_out": h + 1.0, "c_out": c}
    @tf.function(input_signature=[tf.TensorSpec([D], tf.float32, name="enc_frame"), tf.TensorSpec([D], tf.float32, name="dec_out")])
    def joint(self, enc_frame, dec_out):
        tok = tf.one_hot(tf.cast(enc_frame[0], tf.int32), T)
        dur = tf.constant([0., 1., 0., 0., 0.])
        return {"logits": tf.concat([tok, dur], 0) + 0.0 * dec_out[0]}

def save(module, fns, name):
    conv = tf.lite.TFLiteConverter.from_concrete_functions([f.get_concrete_function() for f in fns], module)
    open(f"{out}/{name}", "wb").write(conv.convert())

m = Mel(); save(m, [m.serving_default], "fluid_speech_pro_mel_20s.tflite")
e = Enc(); save(e, [e.serving_default], "fluid_speech_pro_encoder_20s_i8.tflite")
d = Dec(); save(d, [d.predict, d.joint], "fluid_speech_pro_decoder_i8.tflite")
