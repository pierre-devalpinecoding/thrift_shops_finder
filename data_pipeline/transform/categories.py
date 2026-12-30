"""Map source-specific tags, columns, and labels to ProductCategory[] and ShopType."""

from __future__ import annotations

import re
import unicodedata
from typing import Any

from data_pipeline.models import ProductCategory, ShopType


def _strip_accents(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(ch) != "Mn"
    )


def _infer_categories_from_text(text: str) -> set[ProductCategory]:
    norm = _strip_accents(text)
    cats: set[ProductCategory] = set()

    if any(k in norm for k in ("friperie", "freeperie", "vetement", "textile", "mode", "chaussure", "habillement", "maroquinerie", "lingerie", "couture", "dressing", "kilo shop", "guerrisol", "ding fring", "vet'shop", "vet shop", "vetshop")):
        cats.add("clothing")
    if any(k in norm for k in ("meuble", "mobilier", "ameublement", "canape", "chaise", "table", "armoire", "literie")):
        cats.add("furniture")
    if any(k in norm for k in ("vaisselle", "deco", "decoration", "maison", "linge de maison", "bibelot", "arts de la table", "luminaires", "outillage", "bricolage", "quincaillerie", "jardin")):
        cats.add("home_decor")
    if any(k in norm for k in ("livre", "bouquin", "librairie", "bd", "bande dessinee", "cd", "dvd", "vinyle", "disque", "media", "musique", "papeterie", "bouquiniste")):
        cats.add("books_media")
    if any(k in norm for k in ("electronique", "electromenager", "informatique", "ordinateur", "telephone", "smartphone", "hifi", "hi-fi", "audio", "video", "photo", "console", "jeux video", "high-tech", "multimedia", "cash ", "easy cash")):
        cats.add("electronics")
    if any(k in norm for k in ("jouet", "jeu", "puericulture", "enfant", "bebe", "peluche", "jeu de societe")):
        cats.add("toys_children")
    if any(k in norm for k in ("sport", "velo", "bicyclette", "cycle", "camping", "randonnee", "plein air", "ski", "loisir")):
        cats.add("sports_outdoor")
    if any(k in norm for k in ("antiquite", "brocante", "vintage", "collection", "retro", "ancien", "art")):
        cats.add("antiques_vintage")

    return cats


def infer_shop_type(name: str, default: ShopType = "general_second_hand") -> ShopType:
    norm = _strip_accents(name)
    if "emmaus" in norm:
        return "emmaus"
    if "ressourcerie" in norm:
        return "ressourcerie"
    if "recyclerie" in norm:
        return "recyclerie"
    if any(
        k in norm
        for k in (
            "friperie",
            "freeperie",
            "frip'",
            "fripes",
            "kilo shop",
            "kiloshop",
            "guerrisol",
            "ding fring",
            "free'p'star",
            "freepstar",
            "episode",
            "vet'shop",
            "vet shop",
            "vetshop",
        )
    ):
        return "friperie"
    if any(k in norm for k in ("depot-vente", "depot vente", "trocante", "troc.com", "easy cash", "cash converters", "cash express")):
        return "depot_vente"
    if (
        any(
            k in norm
            for k in (
                "secours populaire",
                "secours catholique",
                "croix-rouge",
                "croix rouge",
                "oxfam",
                "armee du salut",
                "boutique solidaire",
                "vestiaire",
                "renfile",
                "brocki",
                "brockenstube",
                "caritas",
                "terre des hommes",
                "hioba",
            )
        )
        or re.search(r"\bcsp\b", norm)
    ):
        return "charity_shop"
    if any(k in norm for k in ("vintage", "brocante", "antiquaire", "antiquites", "retro")):
        return "vintage_shop"
    return default


def _infer_shop_type_from_name(name: str, default: ShopType = "general_second_hand") -> ShopType:
    return infer_shop_type(name, default=default)


# --- OpenStreetMap ---

OSM_SHOP_CATEGORY_MAP: dict[str, list[ProductCategory]] = {
    "clothes": ["clothing"],
    "fashion": ["clothing"],
    "shoes": ["clothing"],
    "bag": ["clothing"],
    "jewelry": ["clothing", "antiques_vintage"],
    "furniture": ["furniture"],
    "interior_decoration": ["home_decor"],
    "houseware": ["home_decor"],
    "kitchenware": ["home_decor"],
    "books": ["books_media"],
    "music": ["books_media"],
    "video": ["books_media"],
    "video_games": ["electronics", "books_media"],
    "electronics": ["electronics"],
    "computer": ["electronics"],
    "mobile_phone": ["electronics"],
    "hifi": ["electronics"],
    "toys": ["toys_children"],
    "baby_goods": ["toys_children"],
    "bicycle": ["sports_outdoor"],
    "sports": ["sports_outdoor"],
    "outdoor": ["sports_outdoor"],
    "antiques": ["antiques_vintage"],
    "collector": ["antiques_vintage"],
    "art": ["antiques_vintage", "home_decor"],
    "musical_instrument": ["books_media", "electronics"],
    "charity": ["general"],
    "second_hand": ["general"],
    "variety_store": ["general"],
    "department_store": ["general"],
}


def map_osm_categories(tags: dict[str, Any], name: str) -> list[ProductCategory]:
    cats: set[ProductCategory] = set()
    shop_val = str(tags.get("shop") or "").strip().lower()
    if shop_val in OSM_SHOP_CATEGORY_MAP:
        cats.update(OSM_SHOP_CATEGORY_MAP[shop_val])

    # Specific OSM sub-tags
    for tag_key in ("second_hand", "clothes", "books", "goods", "sells", "description", "description:fr"):
        val = tags.get(tag_key)
        if isinstance(val, str):
            cats.update(_infer_categories_from_text(val))

    cats.update(_infer_categories_from_text(name))

    # Remove 'general' if more specific categories were found (unless explicitly general charity/second_hand with nothing else)
    if len(cats) > 1 and "general" in cats:
        cats.discard("general")

    return sorted(cats) if cats else ["general"]


def map_osm_shop_type(tags: dict[str, Any], name: str) -> ShopType:
    shop_val = str(tags.get("shop") or "").strip().lower()
    clothes_val = str(tags.get("clothes") or "").strip().lower()
    second_hand_val = str(tags.get("second_hand") or "").strip().lower()

    inferred = _infer_shop_type_from_name(name, default="general_second_hand")
    if inferred != "general_second_hand":
        return inferred
    if shop_val == "charity":
        return "charity_shop"
    if shop_val == "antiques":
        return "vintage_shop"
    if shop_val == "clothes" or "vintage" in clothes_val:
        return "vintage_shop" if "vintage" in clothes_val else "friperie"
    if shop_val == "second_hand" and second_hand_val == "only":
        return "general_second_hand"
    return "general_second_hand"


# --- Ville de Paris Open Data ---

PARIS_BOOL_COLUMN_MAP: dict[str, list[ProductCategory]] = {
    "vetements_linge_maison": ["clothing"],
    "maroquinerie_cordonnerie": ["clothing"],
    "bijoux_montre_horlogerie": ["clothing", "antiques_vintage"],
    "ameublement": ["furniture"],
    "articles_maison": ["home_decor"],
    "bricolage_jardin": ["home_decor"],
    "bois": ["home_decor"],
    "livres_cd_dvd": ["books_media"],
    "instruments_de_musique": ["books_media"],
    "petit_electromenager": ["electronics"],
    "gros_electromenager": ["electronics"],
    "image_son": ["electronics"],
    "telephone_smarphone": ["electronics"],
    "telephone_smartphone": ["electronics"],
    "ordinateur_fixe_portable": ["electronics"],
    "jouets_jeux_puericulture": ["toys_children"],
    "articles_sport": ["sports_outdoor"],
    "velos_pieces_detachees": ["sports_outdoor"],
    "divers": ["general"],
}


def _is_truthy_paris(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val != 0
    if isinstance(val, str):
        return val.strip().lower() in {"oui", "yes", "true", "1", "vrai", "o"}
    return False


def map_paris_categories(attrs: dict[str, Any]) -> list[ProductCategory]:
    cats: set[ProductCategory] = set()
    for col, mapped in PARIS_BOOL_COLUMN_MAP.items():
        if col in attrs and _is_truthy_paris(attrs[col]):
            cats.update(mapped)

    if not cats:
        comment = str(attrs.get("commentaires") or "")
        cats.update(_infer_categories_from_text(comment))

    if len(cats) > 1 and "general" in cats:
        cats.discard("general")

    return sorted(cats) if cats else ["general"]


def map_paris_shop_type(attrs: dict[str, Any], name: str) -> ShopType:
    inferred = _infer_shop_type_from_name(name, default="general_second_hand")
    if inferred != "general_second_hand":
        return inferred

    struct = _strip_accents(str(attrs.get("type_de_structure") or ""))
    if "emmaus" in struct:
        return "emmaus"
    if "ressourcerie" in struct:
        return "ressourcerie"
    if "recyclerie" in struct:
        return "recyclerie"
    if "friperie" in struct:
        return "friperie"
    if "solidaire" in struct or "association" in struct:
        return "charity_shop"
    return "ressourcerie"


# --- REFER ---

REFER_CATEGORY_MAP: dict[str, list[ProductCategory]] = {
    "friperie": ["clothing"],
    "textile": ["clothing"],
    "vêtements": ["clothing"],
    "vetements": ["clothing"],
    "mobilier": ["furniture"],
    "meubles": ["furniture"],
    "livres": ["books_media"],
    "culture": ["books_media"],
    "jouets": ["toys_children"],
    "puériculture": ["toys_children"],
    "puericulture": ["toys_children"],
    "électronique": ["electronics"],
    "electronique": ["electronics"],
    "électroménager": ["electronics"],
    "electromenager": ["electronics"],
    "informatique": ["electronics"],
    "numérique": ["electronics"],
    "numerique": ["electronics"],
    "vélo": ["sports_outdoor"],
    "velo": ["sports_outdoor"],
    "sport": ["sports_outdoor"],
    "vaisselle": ["home_decor"],
    "décoration": ["home_decor"],
    "decoration": ["home_decor"],
    "bricolage": ["home_decor"],
    "antiquités": ["antiques_vintage"],
    "brocante": ["antiques_vintage"],
    "vintage": ["antiques_vintage"],
}


def map_refer_categories(cat_labels: list[str], description: str, name: str) -> list[ProductCategory]:
    cats: set[ProductCategory] = set()
    for label in cat_labels:
        norm_label = _strip_accents(label)
        for key, mapped in REFER_CATEGORY_MAP.items():
            if _strip_accents(key) in norm_label:
                cats.update(mapped)

    cats.update(_infer_categories_from_text(f"{name} {description}"))
    if len(cats) > 1 and "general" in cats:
        cats.discard("general")
    return sorted(cats) if cats else ["general"]


def map_refer_shop_type(cat_labels: list[str], name: str) -> ShopType:
    joined = _strip_accents(" ".join(cat_labels))
    if "emmaus" in joined or "emmaus" in _strip_accents(name):
        return "emmaus"
    if "friperie" in joined:
        return "friperie"
    if "ressourcerie" in joined:
        return "ressourcerie"
    if "recyclerie" in joined:
        return "recyclerie"
    if "boutique solidaire" in joined:
        return "charity_shop"
    if "depot-vente" in joined or "depot vente" in joined:
        return "depot_vente"
    return _infer_shop_type_from_name(name, default="general_second_hand")


# --- ADEME ---

ADEME_SOUS_CAT_MAP: dict[str, list[ProductCategory]] = {
    "vetement": ["clothing"],
    "textile": ["clothing"],
    "chaussure": ["clothing"],
    "linge": ["clothing"],
    "maroquinerie": ["clothing"],
    "bijou": ["clothing", "antiques_vintage"],
    "montre": ["clothing", "antiques_vintage"],
    "meuble": ["furniture"],
    "mobilier": ["furniture"],
    "literie": ["furniture"],
    "sieges": ["furniture"],
    "decoration": ["home_decor"],
    "decorations": ["home_decor"],
    "luminaire": ["home_decor"],
    "vaisselle": ["home_decor"],
    "cuisine": ["home_decor"],
    "bricolage": ["home_decor"],
    "outillage": ["home_decor"],
    "jardin": ["home_decor"],
    "maison": ["home_decor"],
    "livre": ["books_media"],
    "bd": ["books_media"],
    "cd": ["books_media"],
    "dvd": ["books_media"],
    "vinyle": ["books_media"],
    "instrument": ["books_media"],
    "electromenager": ["electronics"],
    "informatique": ["electronics"],
    "telephone": ["electronics"],
    "smartphone": ["electronics"],
    "ecran": ["electronics"],
    "hifi": ["electronics"],
    "audio": ["electronics"],
    "photo": ["electronics"],
    "multimedia": ["electronics"],
    "electronique": ["electronics"],
    "jeu_video": ["electronics"],
    "jouet": ["toys_children"],
    "jeu": ["toys_children"],
    "puericulture": ["toys_children"],
    "sport": ["sports_outdoor"],
    "velo": ["sports_outdoor"],
    "cycle": ["sports_outdoor"],
    "mobilite_electrique": ["sports_outdoor"],
    "loisir": ["sports_outdoor"],
    "antiquite": ["antiques_vintage"],
    "brocante": ["antiques_vintage"],
    "vintage": ["antiques_vintage"],
}


def map_ademe_categories(acheter_services: list[dict[str, Any]], name: str, description: str) -> list[ProductCategory]:
    cats: set[ProductCategory] = set()
    for srv in acheter_services:
        for sc in srv.get("sous_categories") or []:
            norm_sc = _strip_accents(str(sc))
            for key, mapped in ADEME_SOUS_CAT_MAP.items():
                if key in norm_sc:
                    cats.update(mapped)

    cats.update(_infer_categories_from_text(f"{name} {description}"))
    if len(cats) > 1 and "general" in cats:
        cats.discard("general")
    return sorted(cats) if cats else ["general"]


def map_ademe_shop_type(row: dict[str, Any], name: str) -> ShopType:
    inferred = _infer_shop_type_from_name(name, default="general_second_hand")
    if inferred != "general_second_hand":
        return inferred

    type_dacteur = _strip_accents(str(row.get("type_dacteur") or ""))
    services = _strip_accents(str(row.get("type_de_services") or ""))
    if "ressourcerie" in type_dacteur or "ressourcerie" in services:
        return "ressourcerie"
    if "recyclerie" in type_dacteur or "recyclerie" in services:
        return "recyclerie"
    if "ess" in type_dacteur or "solidaire" in services or "association" in type_dacteur:
        return "charity_shop"
    if "depot" in services:
        return "depot_vente"
    return "general_second_hand"
