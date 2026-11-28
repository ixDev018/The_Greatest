"""
THE GREATEST — Clothe AI FastAPI Microservice (Ced's ML Core)
Provides:
  - GET  /health
  - POST /ml/segment-and-tag  (Salient Object Detection + DeepFashion2/ModaNet garment classifier)
  - POST /ml/vton             (VITON-HD / LaDI-VTON / STN 4-stage Virtual Try-On pipeline)
"""

from __future__ import annotations

import os
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from pipelines.segmentation import segment_and_tag_pipeline
from pipelines.vton import run_vton_pipeline

app = FastAPI(
    title="THE GREATEST — Clothe AI Microservice",
    version="1.0.0",
    description="Salient Object Detection, DeepFashion2/ModaNet garment recognition, and VITON-HD/LaDI-VTON try-on API.",
)

origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SegmentRequest(BaseModel):
    imageDataUrl: str
    tolerance: int = Field(default=42, ge=10, le=120)
    hintName: str = ""


class VtonGarment(BaseModel):
    id: str
    instanceId: str | None = None
    name: str
    category: str
    garmentType: str = ""
    color: str
    silhouette: str = "tailored"
    image: str = ""


class VtonConnection(BaseModel):
    id: str = ""
    sourceInstanceId: str
    targetInstanceId: str
    relation: str
    modifiers: list[str] = Field(default_factory=list)
    note: str = ""


class VtonRequest(BaseModel):
    personImage: str | None = None
    garments: list[VtonGarment] = Field(default_factory=list)
    connections: list[VtonConnection] = Field(default_factory=list)
    bodyShape: str = "Hourglass"
    height: float = 168
    chest: float = 88
    waist: float = 68
    hips: float = 94


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "engine": "FastAPI Clothe AI (SOD + DeepFashion2 + VTON)",
        "rembgEnabled": os.getenv("USE_REMBG", "false").lower() == "true",
        "gpuProviderConfigured": bool(os.getenv("REPLICATE_API_TOKEN") or os.getenv("HF_TOKEN")),
    }


@app.post("/ml/segment-and-tag")
def segment_and_tag(req: SegmentRequest) -> dict[str, Any]:
    try:
        return segment_and_tag_pipeline(req.imageDataUrl, tolerance=req.tolerance, hint_name=req.hintName)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Segmentation failed: {exc}") from exc


@app.post("/ml/vton")
def virtual_try_on(req: VtonRequest) -> dict[str, Any]:
    try:
        return run_vton_pipeline(
            garments=[g.model_dump() for g in req.garments],
            connections=[c.model_dump() for c in req.connections],
            body_shape=req.bodyShape,
            height=req.height,
            chest=req.chest,
            waist=req.waist,
            hips=req.hips,
            person_image=req.personImage,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"VTON synthesis failed: {exc}") from exc
