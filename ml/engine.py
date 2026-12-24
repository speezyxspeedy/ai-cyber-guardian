"""Trusted artifact loading, real TensorFlow inference and Integrated Gradients."""
import json
from pathlib import Path

import numpy as np
from scipy.special import softmax

from ml.data import transform


def integrated_gradients(model, matrix, targets, temperature, steps=32):
    import tensorflow as tf
    x = tf.convert_to_tensor(matrix, dtype=tf.float32)
    difference = x
    interpolations = tf.linspace(0., 1., steps + 1)[:, None, None] * difference[None, :, :]
    flat = tf.reshape(interpolations, (-1, x.shape[1]))
    target_ids = tf.tile(tf.convert_to_tensor(targets, dtype=tf.int32), [steps + 1])
    with tf.GradientTape() as tape:
        tape.watch(flat)
        probabilities = tf.nn.softmax(model(flat, training=False) / temperature)
        scores = tf.gather(probabilities, target_ids, axis=1, batch_dims=1)
    gradients = tf.reshape(tape.gradient(scores, flat), tf.shape(interpolations))
    return (difference * tf.reduce_mean((gradients[:-1] + gradients[1:]) / 2, axis=0)).numpy()


class GuardianModel:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.model = None
        self.info = {}
        self.error = None
        if not (self.directory / "manifest.json").is_file():
            return
        try:
            import tensorflow as tf
            self.info = self.read("manifest.json")
            self.pipeline = self.read("preprocessing.json")
            self.features = self.pipeline["features"]
            self.classes = self.info["classes"]
            self.temperature = self.info["temperature"]
            version = self.info["version"]
            threshold = self.info["review_threshold"]
            if not isinstance(version,str) or not 1 <= len(version) <= 32 or not 0 <= threshold <= 1:
                raise ValueError("Invalid model manifest")
            if ("Benign" not in self.classes or len(set(self.classes)) != len(self.classes)
                    or not np.isfinite(self.temperature) or self.temperature <= 0):
                raise ValueError("Invalid class or calibration schema")
            for key in ("median", "mean", "scale"):
                values = np.asarray(self.pipeline[key], dtype=float)
                if values.shape != (len(self.features),) or not np.isfinite(values).all():
                    raise ValueError("Invalid preprocessing schema")
            if min(self.pipeline["scale"]) <= 0:
                raise ValueError("Invalid preprocessing scale")
            model = tf.keras.models.load_model(self.directory / "best.keras", compile=False, safe_mode=True)
            if model.input_shape[-1] != len(self.features) or model.output_shape[-1] != len(self.classes):
                raise ValueError("Model shape does not match the manifest")
            self.model = model
        except Exception as exc:
            self.error = type(exc).__name__

    def read(self, name):
        return json.loads((self.directory / name).read_text(encoding="utf-8"))

    def predict(self, values):
        matrix = transform(values, self.pipeline)
        logits = self.model(matrix, training=False).numpy()
        if not np.isfinite(logits).all():
            raise ValueError("Invalid model outputs")
        return softmax(logits, axis=1), softmax(logits / self.temperature, axis=1)

    def explain(self, values, target):
        matrix = transform([values], self.pipeline)
        scores = integrated_gradients(self.model, matrix, [self.classes.index(target)], self.temperature)[0]
        ranking = np.argsort(-np.abs(scores))[:12]
        return [{"feature": self.features[i], "value": values[i], "contribution": float(scores[i])} for i in ranking]
