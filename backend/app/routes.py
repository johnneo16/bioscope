from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from .ai_reader import AIReader, get_ai_reader, read_symptoms
from .apple_reader import AppleReader, get_apple_reader
from .engine import UnknownRegionError, UnknownSymptomError, analyze, list_regions, load_graph
from .models import AnalyzeRequest, AnalyzeResponse, ParseRequest, ParseResponse, RegionsResponse

router = APIRouter(prefix="/api", tags=["anatomy"])


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "graph_version": load_graph().version}


@router.get("/regions")
def get_regions(
    ai: Annotated[AIReader | None, Depends(get_ai_reader)],
    apple: Annotated[AppleReader | None, Depends(get_apple_reader)],
) -> RegionsResponse:
    return list_regions(load_graph()).model_copy(
        update={"ai_reading": ai is not None, "device_reading": apple is not None and apple.available}
    )


@router.post("/analyze")
def post_analyze(req: AnalyzeRequest) -> AnalyzeResponse:
    try:
        return analyze(load_graph(), req)
    except UnknownRegionError as exc:
        raise HTTPException(404, f"Unknown region: {req.region_id}") from exc
    except UnknownSymptomError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/parse-symptoms")
async def post_parse_symptoms(
    req: ParseRequest,
    ai: Annotated[AIReader | None, Depends(get_ai_reader)],
    apple: Annotated[AppleReader | None, Depends(get_apple_reader)],
) -> ParseResponse:
    if req.quick:
        got = await read_symptoms(req.text, use_ai=False, ai=None)
        return got.model_copy(update={"ai_unavailable": True})
    return await read_symptoms(req.text, use_ai=req.use_ai, ai=ai, apple=apple)
