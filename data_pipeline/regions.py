"""Declarative region configurations loaded from data_pipeline/regions.yaml."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from data_pipeline.models import CountryCode

RegionId = str

REGIONS_YAML_PATH = Path(__file__).resolve().parent / "regions.yaml"

REGION_ALIASES: dict[str, str] = {
    "idf": "paris",
}


@dataclass(frozen=True)
class RegionConfig:
    id: str
    name: str
    short_name: str
    country: CountryCode
    country_label: str
    output_relpath: str
    data_file: str
    report_relpath: str
    overrides_relpath: str
    id_prefix: str
    default_department: str
    allowed_subregions: tuple[str, ...]
    sources: tuple[str, ...]
    center: tuple[float, float]
    default_zoom: int
    bbox: tuple[float, float, float, float]  # (south, west, north, east)
    timezone: str
    subregion_label: str

    @property
    def default_country(self) -> CountryCode:
        return self.country

    @property
    def allowed_departments(self) -> tuple[str, ...]:
        return self.allowed_subregions

    def contains(self, lat: float | None, lng: float | None) -> bool:
        if lat is None or lng is None:
            return False
        south, west, north, east = self.bbox
        return south <= lat <= north and west <= lng <= east

    def output_path(self, repo_root: Path) -> Path:
        return repo_root / self.output_relpath

    def report_path(self, repo_root: Path) -> Path:
        return repo_root / self.report_relpath

    def overrides_path(self, repo_root: Path) -> Path:
        return repo_root / self.overrides_relpath

    def to_manifest_entry(self, shop_count: int | None = None) -> dict[str, Any]:
        south, west, north, east = self.bbox
        entry: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "shortName": self.short_name,
            "country": self.country,
            "countryLabel": self.country_label,
            "dataFile": self.data_file,
            "center": [self.center[0], self.center[1]],
            "defaultZoom": self.default_zoom,
            "bounds": {
                "south": south,
                "north": north,
                "west": west,
                "east": east,
            },
            "timezone": self.timezone,
            "subregionLabel": self.subregion_label,
        }
        if shop_count is not None:
            entry["shopCount"] = shop_count
        return entry


def load_regions_yaml(path: Path = REGIONS_YAML_PATH) -> tuple[str, dict[str, RegionConfig], tuple[str, ...]]:
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    default_region_id = str(raw.get("default_region_id") or "paris")
    regions: dict[str, RegionConfig] = {}
    order: list[str] = []

    for item in raw.get("regions") or []:
        reg_id = str(item["id"]).strip()
        bbox_list = item["bbox"]
        center_list = item["center"]
        cfg = RegionConfig(
            id=reg_id,
            name=str(item["name"]),
            short_name=str(item["short_name"]),
            country=str(item["country"]),  # type: ignore[arg-type]
            country_label=str(item["country_label"]),
            output_relpath=str(item["output"]),
            data_file=str(item["data_file"]),
            report_relpath=str(item["report"]),
            overrides_relpath=str(item["overrides"]),
            id_prefix=str(item["id_prefix"]),
            default_department=str(item["default_department"]),
            allowed_subregions=tuple(str(d) for d in item["allowed_departments"]),
            sources=tuple(str(s) for s in item["sources"]),
            center=(float(center_list[0]), float(center_list[1])),
            default_zoom=int(item["default_zoom"]),
            bbox=(float(bbox_list[0]), float(bbox_list[1]), float(bbox_list[2]), float(bbox_list[3])),
            timezone=str(item["timezone"]),
            subregion_label=str(item["subregion_label"]),
        )
        regions[reg_id] = cfg
        order.append(reg_id)

    return default_region_id, regions, tuple(order)


DEFAULT_REGION_ID, REGIONS, REGION_ORDER = load_regions_yaml()


def resolve_region_id(region_id: str) -> str:
    key = region_id.strip().lower()
    return REGION_ALIASES.get(key, key)


def get_region_config(region_id: str) -> RegionConfig:
    resolved = resolve_region_id(region_id)
    if resolved not in REGIONS:
        raise ValueError(
            f"Unsupported region '{region_id}'. Expected one of: {', '.join(REGION_ORDER)}"
        )
    return REGIONS[resolved]
