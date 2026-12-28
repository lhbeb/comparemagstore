#!/usr/bin/env python3
"""Import the requested Best Buy PS5 Pro product into Takimia."""

from __future__ import annotations

import hashlib
import json
import mimetypes
import os
from pathlib import Path
from urllib.parse import urlparse

import requests


SOURCE_URL = "https://www.bestbuy.com/product/playstation-5-pro-console/JXHQ37TR86"
SOURCE_PRICE = 1460.00
DISCOUNT_PERCENT = 60
SALE_PRICE = round(SOURCE_PRICE * (1 - DISCOUNT_PERCENT / 100), 2)
SLUG = "playstation-5-pro-console"
BUCKET = "product-images"
SUPABASE_URL = os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or os.environ.get("SUPABASE_URL")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
IMAGE_URLS = [
    "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/26c4a888-1a2d-4e44-ab95-bf2c69187e42.png",
    "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/b15bef62-563e-46d5-a3ed-e181d03f83cf.png",
    "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/33ca6efe-c167-46f8-95d6-a2c99ae004a4.jpg",
    "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/7a231b4b-118e-4ec4-9675-9d952c064f39.jpg",
]
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
}


def api_headers(extra: dict[str, str] | None = None) -> dict[str, str]:
    values = {"apikey": SERVICE_KEY or "", "Authorization": f"Bearer {SERVICE_KEY or ''}"}
    values.update(extra or {})
    return values


def database_defaults() -> tuple[str, str | None]:
    rows = []
    for filters in (
        {"select": "payee_email,seller_id", "payee_email": "not.is.null", "limit": "1"},
        {"select": "payee_email,seller_id", "seller_id": "not.is.null", "limit": "1"},
    ):
        response = requests.get(
            f"{SUPABASE_URL}/rest/v1/products",
            headers=api_headers(),
            params=filters,
            timeout=30,
        )
        response.raise_for_status()
        rows = response.json()
        if rows:
            break
    if not rows:
        raise RuntimeError("Takimia needs an existing product to supply seller defaults")
    return rows[0].get("payee_email") or "", rows[0].get("seller_id")


def upload_images() -> list[str]:
    public_urls: list[str] = []
    for index, remote_url in enumerate(IMAGE_URLS, 1):
        image = requests.get(remote_url, headers=HEADERS, timeout=45)
        image.raise_for_status()
        content_type = image.headers.get("content-type", "image/jpeg").split(";", 1)[0]
        if not content_type.startswith("image/"):
            raise RuntimeError(f"Unexpected image response: {content_type}")
        suffix = mimetypes.guess_extension(content_type) or Path(urlparse(remote_url).path).suffix or ".jpg"
        if suffix == ".jpe":
            suffix = ".jpg"
        storage_path = f"{SLUG}/img{index}{suffix}"
        uploaded = requests.post(
            f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{storage_path}",
            headers=api_headers({"Content-Type": content_type, "x-upsert": "true"}),
            data=image.content,
            timeout=60,
        )
        uploaded.raise_for_status()
        public_urls.append(f"{SUPABASE_URL}/storage/v1/object/public/{BUCKET}/{storage_path}")
    return public_urls


def main() -> None:
    if not SUPABASE_URL or not SERVICE_KEY:
        raise RuntimeError("Missing Takimia Supabase environment variables")

    payee_email, seller_id = database_defaults()
    images = upload_images()
    product = {
        "id": f"bestbuy-{hashlib.sha1(SOURCE_URL.encode()).hexdigest()[:20]}",
        "slug": SLUG,
        "title": "PlayStation 5 Pro Console",
        "description": (
            "The PlayStation 5 Pro is designed for high-fidelity console gaming with sharper 4K visuals and "
            "higher, more consistent frame rates. PlayStation Spectral Super Resolution uses AI-enhanced "
            "upscaling to improve image clarity, while advanced ray tracing adds more realistic lighting, "
            "shadows and reflections in supported games. Its 2TB SSD provides substantial space for a digital "
            "game library and fast loading. This is an all-digital console without a built-in disc drive; a "
            "compatible disc drive and vertical stand are available separately."
        ),
        "price": SALE_PRICE,
        "images": images,
        "condition": "Brand New",
        "category": "Video Game Consoles",
        "brand": "Sony Interactive Entertainment",
        "payee_email": payee_email,
        "currency": "USD",
        "checkout_link": "",
        "checkout_flow": "stripe",
        "rating": 4.8,
        "review_count": 5476,
        "reviews": [],
        "in_stock": True,
        "is_featured": False,
        "seller_id": seller_id,
        "collections": ["video-game-consoles", "playstation"],
        "published": True,
        "meta": {
            "published": True,
            "gmc_enabled": False,
            "targetMarket": "us",
            "source": SOURCE_URL,
            "source_sku": "12906125",
            "source_model": "1000046529/1000050805",
            "source_price": SOURCE_PRICE,
            "discount_percent": DISCOUNT_PERCENT,
            "import_batch": "bestbuy-ps5-pro-import-2026-10-09",
        },
    }
    response = requests.post(
        f"{SUPABASE_URL}/rest/v1/products?on_conflict=slug",
        headers=api_headers({"Content-Type": "application/json", "Prefer": "resolution=merge-duplicates,return=representation"}),
        data=json.dumps(product),
        timeout=45,
    )
    response.raise_for_status()
    row = response.json()[0]
    print(json.dumps({
        "id": row["id"],
        "slug": row["slug"],
        "price": row["price"],
        "image_count": len(row.get("images") or []),
        "published": row.get("published"),
        "gmc_enabled": (row.get("meta") or {}).get("gmc_enabled"),
    }, indent=2))


if __name__ == "__main__":
    main()
