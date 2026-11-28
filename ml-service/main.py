"""
THE GREATEST — Clothe AI FastAPI Microservice (Ced's ML Core)
Provides:
  - GET  /health
  - POST /ml/segment-and-tag  (Salient Object Detection + studio framing + DeepFashion2/ModaNet classifier)
  - POST /ml/texture-prep     (Free Pillow + NumPy Front+Back UV texture atlas & Sobel/luminance bump map)
  - POST /ml/reconstruct-3d   (Optional free open-source TripoSR / Hunyuan3D-2 / HF Space .glb generator)
  - POST /ml/vton             (VITON-HD / LaDI-VTON / STN 4-stage Virtual Try-On pipeline)
"""

from __future__ import annotations

import os
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from pipelines.reconstruct_3d import (
    GENERATED_MODELS_DIR,
    has_cuda_gpu,
    is_reconstruct_3d_configured,
    run_reconstruct_3d_pipeline,
)
from pipelines.segmentation import segment_and_tag_pipeline
from pipelines.texture_prep import prepare_garment_textures
from pipelines.vton import run_vton_pipeline

app = FastAPI(
    title="THE GREATEST — Clothe AI Microservice",
    version="1.1.0",
    description="Salient Object Detection, UV texture/bump prep, optional open-source 3D .glb reconstruction, and VTON API.",
)

origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

GENERATED_MODELS_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/static/models", StaticFiles(directory=str(GENERATED_MODELS_DIR)), name="models")


class SegmentRequest(BaseModel):
    imageDataUrl: str
    tolerance: int = Field(default=42, ge=10, le=120)
    hintName: str = ""


class TexturePrepRequest(BaseModel):
    frontImage: str
    backImage: str | None = None
    maxSize: int = Field(default=1024, ge=256, le=1024)
    preferWebp: bool = True


class Reconstruct3DRequest(BaseModel):
    frontImage: str
    backImage: str | None = None
    sideImage: str | None = None
    category: str = "tops"
    garmentType: str = ""
    itemId: str = ""
    maxTriangles: int = Field(default=15000, ge=1000, le=50000)
    maxTextureSize: int = Field(default=1024, ge=256, le=2048)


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
        "engine": "FastAPI Clothe AI (SOD + UV Texture Prep + 3D + VTON)",
        "rembgEnabled": os.getenv("USE_REMBG", "false").lower() == "true",
        "cudaAvailable": has_cuda_gpu(),
        "reconstruct3dConfigured": is_reconstruct_3d_configured(),
        "gpuProviderConfigured": bool(os.getenv("REPLICATE_API_TOKEN") or os.getenv("HF_TOKEN")),
    }


@app.post("/ml/segment-and-tag")
def segment_and_tag(req: SegmentRequest) -> dict[str, Any]:
    try:
        return segment_and_tag_pipeline(req.imageDataUrl, tolerance=req.tolerance, hint_name=req.hintName)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Segmentation failed: {exc}") from exc


@app.post("/ml/texture-prep")
def texture_prep(req: TexturePrepRequest) -> dict[str, Any]:
    try:
        return prepare_garment_textures(
            front_data_url=req.frontImage,
            back_data_url=req.backImage,
            max_size=req.maxSize,
            prefer_webp=req.preferWebp,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Texture prep failed: {exc}") from exc


@app.post("/ml/reconstruct-3d")
def reconstruct_3d(req: Reconstruct3DRequest) -> dict[str, Any]:
    # Gracefully handles missing GPU/3D generator with structured fallback payload (zero hard errors)
    try:
        return run_reconstruct_3d_pipeline(
            front_image=req.frontImage,
            back_image=req.backImage,
            side_image=req.sideImage,
            category=req.category,
            garment_type=req.garmentType,
            item_id=req.itemId,
            max_triangles=req.maxTriangles,
            max_texture_size=req.maxTextureSize,
        )
    except Exception as exc:
        return {
            "available": False,
            "status": "fallback",
            "engine": "Tier 1/2 Fallback (Photo-Textured UV Mannequin)",
            "model3dUrl": None,
            "glbBase64": None,
            "triangleCount": None,
            "textureSize": None,
            "message": f"Optional 3D reconstruction skipped ({exc}); using photo-textured 3D mannequin.",
        }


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
