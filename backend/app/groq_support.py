import os
from io import BytesIO
from threading import Lock

import pypdfium2 as pdfium
from PIL import Image
from pydantic_ai import BinaryContent

# PDFium cannot render concurrently on multiple threads.
_render_lock = Lock()


def model_for(feature: str) -> str:
    override = os.getenv(feature.upper().replace("-", "_") + "_MODEL") or os.getenv(
        "AI_MODEL"
    )
    if override in ("mock", "disabled"):
        return override
    name = override or os.getenv("GROQ_MODEL")
    if not os.getenv("GROQ_API_KEY") or not name:
        return "disabled"
    name = name.removeprefix("groq:")
    if not name or ":" in name:
        return "disabled"
    return "groq:" + name


def _jpeg(image: Image.Image) -> BinaryContent:
    image.thumbnail((1800, 1800))
    output = BytesIO()
    image.convert("RGB").save(output, "JPEG", quality=85)
    return BinaryContent(data=output.getvalue(), media_type="image/jpeg")


def images(file: BinaryContent) -> list[BinaryContent]:
    if file.media_type != "application/pdf":
        with Image.open(BytesIO(file.data)) as im:
            return [_jpeg(im)]
    with _render_lock, pdfium.PdfDocument(file.data) as pdf:
        if not 1 <= len(pdf) <= 10:
            raise ValueError("Unsupported page count")
        # Groq accepts three images. Tile longer documents without dropping pages.
        per_image = (len(pdf) + 2) // 3
        result = []
        for start in range(0, len(pdf), per_image):
            count = min(per_image, len(pdf) - start)
            columns = 1 if count == 1 else 2
            size = 1800 // columns
            sheet = Image.new(
                "RGB",
                (size * columns, size * ((count + columns - 1) // columns)),
                "white",
            )
            for i in range(count):
                page = pdf[start + i]
                scale = min(2.5, size / max(page.get_size()))
                bitmap = page.render(scale=scale)
                sheet.paste(bitmap.to_pil(), (i % columns * size, i // columns * size))
                bitmap.close()
                page.close()
            result.append(_jpeg(sheet))
        return result
