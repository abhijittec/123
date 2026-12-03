"""Train a tiny PneumoniaMNIST classifier and export demo artifacts.

Uses only the dataset's train/val/test arrays. Model choice and the decision
threshold are picked on val. Test is scored once, after that choice is frozen.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, roc_auc_score
from sklearn.neural_network import MLPClassifier

ROOT = Path(__file__).resolve().parents[1]
NPZ = Path("/tmp/cxr/pneumoniamnist.npz")
MODEL_PATH = ROOT / "src" / "lib" / "cxr" / "model.json"
SAMPLES_PATH = ROOT / "src" / "lib" / "cxr" / "samples.json"
METRICS_PATH = ROOT / "model" / "metrics.json"
CHECKS_PATH = ROOT / "model" / "sample-checks.json"
PUBLIC_DIR = ROOT / "public" / "cxr"
SAMPLES_PER_CLASS = 3


def flatten(images: np.ndarray) -> np.ndarray:
    return images.reshape(len(images), -1).astype(np.float32) / 255.0


def labels(raw: np.ndarray) -> np.ndarray:
    return raw.reshape(-1).astype(np.int32)


def predict_proba(model, x: np.ndarray) -> np.ndarray:
    return model.predict_proba(x)[:, 1].astype(np.float64)


def best_threshold(y: np.ndarray, p: np.ndarray) -> tuple[float, float]:
    """Pick a threshold on val that maximizes balanced accuracy."""
    best_t, best_score = 0.5, -1.0
    for t in np.linspace(0.05, 0.95, 37):
        pred = (p >= t).astype(np.int32)
        tp = np.sum((pred == 1) & (y == 1))
        tn = np.sum((pred == 0) & (y == 0))
        fp = np.sum((pred == 1) & (y == 0))
        fn = np.sum((pred == 0) & (y == 1))
        sens = tp / (tp + fn) if (tp + fn) else 0.0
        spec = tn / (tn + fp) if (tn + fp) else 0.0
        score = 0.5 * (sens + spec)
        if score > best_score:
            best_score = float(score)
            best_t = float(t)
    return best_t, best_score


def pack_scores(y: np.ndarray, p: np.ndarray, threshold: float) -> dict:
    pred = (p >= threshold).astype(np.int32)
    tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
    return {
        "accuracy": float(np.mean(pred == y)),
        "auc": float(roc_auc_score(y, p)),
        "threshold": threshold,
        "confusionMatrix": {
            "labels": ["normal", "pneumonia"],
            "matrix": [[int(tn), int(fp)], [int(fn), int(tp)]],
            "tn": int(tn),
            "fp": int(fp),
            "fn": int(fn),
            "tp": int(tp),
        },
        "n": int(len(y)),
        "positiveRate": float(np.mean(y == 1)),
    }


def sample_weights(y: np.ndarray) -> np.ndarray:
    n = len(y)
    n0 = max(int(np.sum(y == 0)), 1)
    n1 = max(int(np.sum(y == 1)), 1)
    return np.where(y == 1, n / (2.0 * n1), n / (2.0 * n0)).astype(np.float32)


def export_logreg(model: LogisticRegression, threshold: float) -> dict:
    coef = model.coef_.reshape(-1).astype(np.float64)
    return {
        "format": "cxr-tiny-v1",
        "runtime": "json-weights",
        "task": "binary",
        "labels": ["normal", "pneumonia"],
        "positiveIndex": 1,
        "input": {"height": 28, "width": 28, "channels": 1, "scale": 255},
        "threshold": threshold,
        "kind": "logreg",
        "weights": coef.tolist(),
        "bias": float(model.intercept_[0]),
    }


def export_mlp(model: MLPClassifier, threshold: float) -> dict:
    w1 = model.coefs_[0].T.astype(np.float64)  # (hidden, 784)
    b1 = model.intercepts_[0].astype(np.float64)
    w2 = model.coefs_[1].reshape(-1).astype(np.float64)
    b2 = float(model.intercepts_[1][0])
    return {
        "format": "cxr-tiny-v1",
        "runtime": "json-weights",
        "task": "binary",
        "labels": ["normal", "pneumonia"],
        "positiveIndex": 1,
        "input": {"height": 28, "width": 28, "channels": 1, "scale": 255},
        "threshold": threshold,
        "kind": "mlp",
        "hidden": int(w1.shape[0]),
        "activation": "relu",
        "w1": w1.reshape(-1).tolist(),
        "b1": b1.tolist(),
        "w2": w2.tolist(),
        "b2": b2,
    }


def first_indices(y: np.ndarray, label: int, count: int) -> list[int]:
    hits = np.flatnonzero(y == label)
    if len(hits) < count:
        raise SystemExit(f"test split has only {len(hits)} samples of class {label}")
    return hits[:count].tolist()


def main() -> None:
    data = np.load(NPZ)
    x_train, y_train = flatten(data["train_images"]), labels(data["train_labels"])
    x_val, y_val = flatten(data["val_images"]), labels(data["val_labels"])
    x_test, y_test = flatten(data["test_images"]), labels(data["test_labels"])

    candidates: list[tuple[str, object]] = []
    for c in (0.01, 0.1, 1.0, 10.0):
        clf = LogisticRegression(
            C=c,
            class_weight="balanced",
            max_iter=800,
            solver="lbfgs",
        )
        clf.fit(x_train, y_train)
        candidates.append((f"logreg-C{c}", clf))

    sw = sample_weights(y_train)
    for hidden in (16, 32):
        mlp = MLPClassifier(
            hidden_layer_sizes=(hidden,),
            activation="relu",
            solver="adam",
            alpha=1e-4,
            batch_size=128,
            learning_rate_init=1e-3,
            max_iter=40,
            random_state=0,
            early_stopping=True,
            n_iter_no_change=5,
            validation_fraction=0.1,
        )
        mlp.fit(x_train, y_train, sample_weight=sw)
        candidates.append((f"mlp-{hidden}", mlp))

    ranked = []
    for name, model in candidates:
        p = predict_proba(model, x_val)
        threshold, bal = best_threshold(y_val, p)
        auc = float(roc_auc_score(y_val, p))
        acc = float(np.mean((p >= threshold) == y_val))
        ranked.append((auc, bal, acc, name, model, threshold))
        print(f"val {name}: auc={auc:.4f} bal_acc={bal:.4f} acc={acc:.4f} t={threshold:.3f}")

    ranked.sort(key=lambda row: (row[0], row[1]), reverse=True)
    auc, bal, acc, name, model, threshold = ranked[0]
    classes = [int(c) for c in model.classes_]
    if classes != [0, 1]:
        raise SystemExit(f"expected classes [0, 1], got {classes}")
    print(f"selected {name} on val auc={auc:.4f}")

    test_p = predict_proba(model, x_test)
    test_scores = pack_scores(y_test, test_p, threshold)
    val_scores = pack_scores(y_val, predict_proba(model, x_val), threshold)
    print(
        "test acc={accuracy:.4f} auc={auc:.4f} cm={matrix}".format(
            **{
                "accuracy": test_scores["accuracy"],
                "auc": test_scores["auc"],
                "matrix": test_scores["confusionMatrix"]["matrix"],
            }
        )
    )

    if isinstance(model, LogisticRegression):
        exported = export_logreg(model, threshold)
    else:
        exported = export_mlp(model, threshold)

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    METRICS_PATH.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    MODEL_PATH.write_text(json.dumps(exported))

    test_images = data["test_images"]
    by_class: dict[str, list[dict]] = {"normal": [], "pneumonia": []}
    checks: list[dict] = []
    for label, label_name in ((0, "normal"), (1, "pneumonia")):
        for index in first_indices(y_test, label, SAMPLES_PER_CLASS):
            image = test_images[index]
            file_name = f"sample-{index:03d}.png"
            Image.fromarray(image, mode="L").save(PUBLIC_DIR / file_name)
            pixels = x_test[index].astype(np.float32).round(6)
            saved = np.asarray(Image.open(PUBLIC_DIR / file_name), dtype=np.float32) / 255.0
            if saved.shape != (28, 28) or not np.allclose(saved.reshape(-1), pixels, atol=1e-5):
                raise SystemExit(f"png did not match test pixels for index {index}")
            prob = float(test_p[index])
            entry = {
                "id": f"test-{index}",
                "file": f"/cxr/{file_name}",
                "testIndex": int(index),
                "groundTruth": label_name,
                "pixels": pixels.tolist(),
            }
            by_class[label_name].append(entry)
            checks.append({"id": entry["id"], "probability": round(prob, 6)})

    # Interleave classes so the picker order does not group labels.
    chosen = [item for pair in zip(by_class["normal"], by_class["pneumonia"]) for item in pair]
    manifest = {
        "note": "Held-out PneumoniaMNIST test pixels. groundTruth is display-only and is not a model input.",
        "samples": chosen,
    }
    SAMPLES_PATH.write_text(json.dumps(manifest))
    CHECKS_PATH.write_text(json.dumps(checks, indent=2) + "\n")
    stale = PUBLIC_DIR / "samples.json"
    if stale.exists():
        stale.unlink()

    if isinstance(model, LogisticRegression):
        parameters = int(np.size(model.coef_) + np.size(model.intercept_))
    else:
        parameters = int(
            sum(np.size(c) for c in model.coefs_)
            + sum(np.size(b) for b in model.intercepts_)
        )
    metrics = {
        "dataset": "PneumoniaMNIST",
        "source": "MedMNIST pneumoniamnist.npz train/val/test splits",
        "input": "28x28 grayscale, pixels divided by 255",
        "classes": {"0": "normal", "1": "pneumonia"},
        "model": name,
        "parameters": parameters,
        "runtime": "json-weights (small in-browser forward pass, no GPU)",
        "selection": "highest validation AUC; threshold maximizes validation balanced accuracy",
        "validation": val_scores,
        "test": test_scores,
        "counts": {
            "train": int(len(y_train)),
            "val": int(len(y_val)),
            "test": int(len(y_test)),
        },
        "disclaimer": "Research demo on 28x28 PneumoniaMNIST. Not a medical device and not a diagnosis.",
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2) + "\n")
    print(f"wrote {MODEL_PATH}")
    print(f"wrote {METRICS_PATH}")


if __name__ == "__main__":
    main()
