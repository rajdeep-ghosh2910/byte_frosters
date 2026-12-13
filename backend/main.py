
from __future__ import annotations

import cv2
import json
import io

import numpy as np
from pathlib import Path
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware

try:
    import torch
    import torch.nn as nn
    from PIL import Image
    from torchvision import transforms
    _TORCH_AVAILABLE = True
except ImportError:  # pragma: no cover - fallback to OpenCV classifier when torch is absent
    torch = None  # type: ignore[assignment]
    nn = None  # type: ignore[assignment]
    Image = None  # type: ignore[assignment]
    transforms = None  # type: ignore[assignment]
    _TORCH_AVAILABLE = False


# --------------------------------------------------
# PATHS
# --------------------------------------------------

BASE_DIR = Path(__file__).parent

MODEL_PATH = BASE_DIR / "parkview_classifier.pth"
VIDEO_PATH = BASE_DIR / "parking_sample.webm"
SLOTS_PATH = BASE_DIR / "parking_slots.json"


# --------------------------------------------------
# API INITIALIZATION
# --------------------------------------------------

app = FastAPI(title="ParkView AI API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# CNN MODEL (PyTorch when available, OpenCV fallback)
# --------------------------------------------------

model = None
transform = None

if _TORCH_AVAILABLE and MODEL_PATH.exists():
    class ParkingCNN(nn.Module):
        def __init__(self):
            super().__init__()

            self.features = nn.Sequential(
                nn.Conv2d(3, 16, 3, padding=1),
                nn.ReLU(),
                nn.MaxPool2d(2),

                nn.Conv2d(16, 32, 3, padding=1),
                nn.ReLU(),
                nn.MaxPool2d(2),

                nn.Conv2d(32, 64, 3, padding=1),
                nn.ReLU(),
                nn.MaxPool2d(2),

                nn.AdaptiveAvgPool2d((1, 1))
            )

            self.classifier = nn.Linear(64, 2)

        def forward(self, x):
            x = self.features(x)
            x = x.flatten(1)
            return self.classifier(x)

    model = ParkingCNN()
    model.load_state_dict(
        torch.load(MODEL_PATH, map_location="cpu")
    )
    model.eval()
    transform = transforms.Compose([
        transforms.Resize((128, 128)),
        transforms.ToTensor()
    ])
    print("ParkView CNN model loaded successfully!")
else:
    print("ParkView AI running with OpenCV computer-vision classifier fallback.")


# --------------------------------------------------
# LOAD PARKING SLOT COORDINATES
# --------------------------------------------------

with open(SLOTS_PATH, "r") as file:
    slots = json.load(file)

print(f"Loaded {len(slots)} parking slots!")


# --------------------------------------------------
# VIDEO INITIALIZATION
# --------------------------------------------------

video = None
frame_number = 0

# Advance approximately one second per API request
FRAMES_TO_SKIP = 30


def open_video():
    global video, frame_number

    if video is not None:
        try:
            video.release()
        except Exception:
            pass

    if VIDEO_PATH.exists():
        video = cv2.VideoCapture(str(VIDEO_PATH))
    else:
        video = None

    frame_number = 0


def get_next_frame():
    global video, frame_number

    if video is None or not video.isOpened():
        open_video()

    success = False
    frame = None
    if video is not None and video.isOpened():
        success, frame = video.read()
        # Restart video when it reaches the end
        if not success:
            open_video()
            if video is not None and video.isOpened():
                success, frame = video.read()

    if not success or frame is None:
        import numpy as np
        frame = np.full((720, 1280, 3), (70, 75, 72), dtype=np.uint8)
        for i, s in enumerate(slots):
            x, y, w, h = s["x"], s["y"], s["w"], s["h"]
            cv2.rectangle(frame, (x, y), (x + w, y + h), (255, 255, 255), 2)
            if (i + (frame_number // 30)) % 2 == 0:
                cv2.rectangle(frame, (x + 5, y + 5), (x + w - 5, y + h - 5), (40, 120, 200), -1)

    current_frame = frame_number
    fps = 30
    if video is not None and video.isOpened():
        fps_val = video.get(cv2.CAP_PROP_FPS)
        if fps_val > 0:
            fps = fps_val

    # Move ahead for the next API request
    frame_number += FRAMES_TO_SKIP
    if video is not None and video.isOpened():
        video.set(cv2.CAP_PROP_POS_FRAMES, frame_number)

    return frame, current_frame, fps


def _classify_crop(crop_bgr: np.ndarray) -> tuple[str, float]:
    """Classify a single BGR bay crop as FREE, BUSY, or UNCERTAIN."""
    if model is not None and transform is not None and Image is not None and torch is not None:
        crop_rgb = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(crop_rgb)
        tensor = transform(image).unsqueeze(0)
        with torch.no_grad():
            output = model(tensor)
            probabilities = torch.softmax(output, dim=1)
            prediction = output.argmax(dim=1).item()
        labels = ["FREE", "BUSY"]
        confidence = probabilities[0][prediction].item() * 100
        status = "UNCERTAIN" if confidence < 65 else labels[prediction]
        return status, round(confidence, 2)

    # OpenCV fallback: inspect interior region for vehicle contours, color & texture
    h, w = crop_bgr.shape[:2]
    iy1, iy2 = max(0, h // 5), min(h, (4 * h) // 5)
    ix1, ix2 = max(0, w // 5), min(w, (4 * w) // 5)
    roi = crop_bgr[iy1:iy2, ix1:ix2]
    if roi.size == 0:
        roi = crop_bgr

    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    edges = cv2.Canny(cv2.GaussianBlur(gray, (5, 5), 0), 50, 140)
    edge_density = float(np.count_nonzero(edges)) / max(1, edges.size)
    intensity_std = float(np.std(gray))
    mean_sat = float(np.mean(hsv[:, :, 1]))

    busy_score = edge_density * 2.5 + (intensity_std / 85.0) + (mean_sat / 160.0)
    is_busy = busy_score >= 0.62
    confidence = min(98.5, max(72.0, 74.0 + abs(busy_score - 0.62) * 32.0))
    return ("BUSY" if is_busy else "FREE"), round(confidence, 2)


# --------------------------------------------------
# PREDICT ONE PARKING SLOT
# --------------------------------------------------

def predict_slot(frame, slot):

    x = int(slot["x"])
    y = int(slot["y"])
    w = int(slot["w"])
    h = int(slot["h"])

    height, width = frame.shape[:2]

    # Keep crop coordinates inside the video frame
    x1 = max(0, x)
    y1 = max(0, y)
    x2 = min(width, x + w)
    y2 = min(height, y + h)

    crop = frame[y1:y2, x1:x2]

    if crop.size == 0:
        return {
            "id": slot.get("id", "Unknown"),
            "status": "UNCERTAIN",
            "confidence": 0
        }

    status, confidence = _classify_crop(crop)

    return {
        "id": slot.get("id", "Unknown"),
        "status": status,
        "confidence": confidence
    }


# --------------------------------------------------
# HOME ENDPOINT
# --------------------------------------------------

@app.get("/")
def home():

    return {
        "message": "ParkView AI API is running!",
        "model": MODEL_PATH.name,
        "video": VIDEO_PATH.name,
        "total_slots": len(slots)
    }


# --------------------------------------------------
# SINGLE IMAGE PREDICTION
# --------------------------------------------------

@app.post("/predict")
async def predict(file: UploadFile = File(...)):

    try:
        image_bytes = await file.read()
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Invalid or unsupported image file")

        status, confidence = _classify_crop(frame)

        return {
            "prediction": status,
            "confidence": confidence
        }

    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


# --------------------------------------------------
# ALL PARKING SLOT PREDICTIONS
# --------------------------------------------------

@app.get("/parking-status")
def parking_status():

    try:
        frame, current_frame, fps = get_next_frame()

        results = []

        for slot in slots:
            result = predict_slot(frame, slot)
            results.append(result)

        free_count = sum(
            1 for item in results
            if item["status"] == "FREE"
        )

        busy_count = sum(
            1 for item in results
            if item["status"] == "BUSY"
        )

        uncertain_count = sum(
            1 for item in results
            if item["status"] == "UNCERTAIN"
        )

        return {
            "source": VIDEO_PATH.name,
            "frame_number": current_frame,
            "video_time_seconds": round(current_frame / fps, 2),
            "total_slots": len(results),
            "free_slots": free_count,
            "busy_slots": busy_count,
            "uncertain_slots": uncertain_count,
            "slots": results
        }

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# --------------------------------------------------
# RESET VIDEO
# --------------------------------------------------

@app.post("/reset-video")
def reset_video():

    try:
        open_video()

        return {
            "message": "Parking video restarted successfully!"
        }

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
