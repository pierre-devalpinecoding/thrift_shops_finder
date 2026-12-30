"""Region configurations for TROUVÉ multi-region data pipelines."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Literal

RegionId = Literal["idf", "geneva", "lausanne"]
CountryCode = Literal["FR", "CH"]


@dataclass(frozen=True)
class RegionConfig:
    id: RegionId
    name: str
    output_relpath: str
    report_relpath: str
    id_prefix: str
    bbox: tuple[float, float, float, float]  # (south, west, north, east)
    allowed_subregions: tuple[str, ...]
    default_country: CountryCode
    overrides_relpath: str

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


REGIONS: dict[RegionId, RegionConfig] = {
    "idf": RegionConfig(
        id="idf",
        name="Paris & Île-de-France",
        output_relpath="public/data/shops.json",
        report_relpath="data_pipeline/reports/validation-report.json",
        id_prefix="idf",
        bbox=(48.10, 1.40, 49.25, 3.60),
        allowed_subregions=("75", "77", "78", "91", "92", "93", "94", "95"),
        default_country="FR",
        overrides_relpath="data_pipeline/overrides/shops_overrides.yaml",
    ),
    "geneva": RegionConfig(
        id="geneva",
        name="Genève & alentours",
        output_relpath="public/data/shops-geneva.json",
        report_relpath="data_pipeline/reports/validation-report-geneva.json",
        id_prefix="ge",
        bbox=(46.08, 5.95, 46.375, 6.325),
        allowed_subregions=("GE", "VD", "01", "74"),
        default_country="CH",
        overrides_relpath="data_pipeline/overrides/shops_overrides_geneva.yaml",
    ),
    "lausanne": RegionConfig(
        id="lausanne",
        name="Lausanne & Arc lémanique",
        output_relpath="public/data/shops-lausanne.json",
        report_relpath="data_pipeline/reports/validation-report-lausanne.json",
        id_prefix="vd",
        bbox=(46.375, 6.325, 46.72, 6.96),
        allowed_subregions=("VD",),
        default_country="CH",
        overrides_relpath="data_pipeline/overrides/shops_overrides_lausanne.yaml",
    ),
}

REGION_ORDER: tuple[RegionId, ...] = ("idf", "geneva", "lausanne")


def get_region_config(region_id: str) -> RegionConfig:
    if region_id not in REGIONS:
        raise ValueError(f"Unsupported region '{region_id}'. Expected one of: {', '.join(REGION_ORDER)}")
    return REGIONS[region_id]  # type: ignore[index]
