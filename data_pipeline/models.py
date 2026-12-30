"""Pydantic models matching src/types/shop.ts and internal ETL records."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ProductCategory = Literal[
    "clothing",
    "furniture",
    "home_decor",
    "books_media",
    "electronics",
    "toys_children",
    "sports_outdoor",
    "antiques_vintage",
    "general",
]

ShopType = Literal[
    "friperie",
    "ressourcerie",
    "recyclerie",
    "emmaus",
    "depot_vente",
    "vintage_shop",
    "charity_shop",
    "general_second_hand",
]

IdfDepartment = Literal["75", "77", "78", "91", "92", "93", "94", "95"]

ShopDepartment = Literal["75", "77", "78", "91", "92", "93", "94", "95", "GE", "VD", "01", "74"]

CountryCode = Literal["FR", "CH"]

ImageType = Literal["exterior", "interior", "products", "logo", "other"]

DataConfidence = Literal["high", "medium", "low"]

DataSourceName = Literal["osm", "paris_open_data", "refer", "ademe", "manual_override"]


class ShopImage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str
    source: str
    publishedAt: str | None = None
    imageType: ImageType
    attribution: str | None = None


class DataSourceRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: DataSourceName
    sourceId: str
    paternite: str | None = None
    sourceUrl: str | None = None
    fetchedAt: str


class Shop(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    description: str | None = None
    latitude: float
    longitude: float
    address: str | None = None
    postalCode: str | None = None
    city: str | None = None
    department: ShopDepartment
    country: CountryCode | None = None
    categories: list[ProductCategory] = Field(min_length=1)
    shopType: ShopType
    openingHours: str | None = None
    phone: str | None = None
    website: str | None = None
    instagramUrl: str | None = None
    googleMapsUrl: str
    images: list[ShopImage] = Field(default_factory=list)
    dataSources: list[DataSourceRef] = Field(min_length=1)
    lastVerified: str | None = None
    lastUpdated: str
    dataConfidence: DataConfidence
    conflicts: list[dict[str, Any]] | None = None


class CatalogueSourceMeta(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    license: str
    attribution: str
    recordCount: int
    fetchedAt: str


class ShopCatalogue(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schemaVersion: Literal["1.0.0"] = "1.0.0"
    catalogueVersion: str
    regionId: str | None = None
    regionName: str | None = None
    generatedAt: str
    totalShops: int
    sources: list[CatalogueSourceMeta]
    shops: list[Shop]


class RawShopRecord(BaseModel):
    """Intermediate source record before normalization/deduplication."""

    source: DataSourceName
    source_id: str
    name: str
    description: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    address: str | None = None
    postal_code: str | None = None
    city: str | None = None
    department: str | None = None
    country: CountryCode | None = None
    categories: list[ProductCategory] = Field(default_factory=list)
    shop_type: ShopType = "general_second_hand"
    opening_hours: str | None = None
    phone: str | None = None
    website: str | None = None
    instagram_url: str | None = None
    images: list[ShopImage] = Field(default_factory=list)
    paternite: str | None = None
    source_url: str | None = None
    fetched_at: str
    last_verified: str | None = None
    siret: str | None = None
    contributor_ids: list[str] = Field(default_factory=list)
    raw_tags: dict[str, Any] = Field(default_factory=dict)
