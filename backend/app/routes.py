from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from .engine import UnknownRegionError, UnknownSymptomError, analyze, list_regions, load_graph
from .models import AnalyzeRequest, AnalyzeResponse, ParseRequest, ParseResponse, RegionsResponse
from .parser import SymptomParser, get_parser

router = APIRouter(prefix="/api", tags=["anatomy"])


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "graph_version": load_graph().version}


@router.get("/regions")
def get_regions() -> RegionsResponse:
    return list_regions(load_graph())


@router.post("/analyze")
def post_analyze(req: AnalyzeRequest) -> AnalyzeResponse:
    try:
        return analyze(load_graph(), req)
    except UnknownRegionError as exc:
        raise HTTPException(404, f"Unknown region: {req.region_id}") from exc
    except UnknownSymptomError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/parse-symptoms")
def post_parse_symptoms(
    req: ParseRequest, parser: Annotated[SymptomParser, Depends(get_parser)]
) -> ParseResponse:
    return parser.parse(req.text)
