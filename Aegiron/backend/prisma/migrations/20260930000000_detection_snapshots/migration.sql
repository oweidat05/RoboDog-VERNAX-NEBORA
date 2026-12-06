-- Existing media records remain metadata-only; new snapshots store their bytes
-- in the same transaction as the detection link and normalized bounding box.
ALTER TABLE "media_assets" ADD COLUMN "content_bytes" BYTEA;
ALTER TABLE "detections" ADD COLUMN "bounding_box" JSONB;

ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_content_consistency_check"
CHECK (
  "content_bytes" IS NULL OR (
    octet_length("content_bytes") = "byte_size"
    AND "byte_size" BETWEEN 1 AND 2097152
    AND "mime_type" IN ('image/jpeg', 'image/png')
    AND "width_px" IS NOT NULL AND "height_px" IS NOT NULL
    AND "width_px" BETWEEN 1 AND 4096
    AND "height_px" BETWEEN 1 AND 4096
  )
);

ALTER TABLE "detections" ADD CONSTRAINT "detections_bounding_box_consistency_check"
CHECK (
  "bounding_box" IS NULL OR (
    "source_frame_id" IS NOT NULL AND
    CASE WHEN jsonb_typeof("bounding_box") = 'object'
      AND "bounding_box" ?& ARRAY['x', 'y', 'width', 'height']
      AND "bounding_box" - ARRAY['x', 'y', 'width', 'height'] = '{}'::jsonb
      AND jsonb_typeof("bounding_box"->'x') = 'number'
      AND jsonb_typeof("bounding_box"->'y') = 'number'
      AND jsonb_typeof("bounding_box"->'width') = 'number'
      AND jsonb_typeof("bounding_box"->'height') = 'number'
    THEN
      ("bounding_box"->>'x')::numeric >= 0
      AND ("bounding_box"->>'y')::numeric >= 0
      AND ("bounding_box"->>'width')::numeric > 0
      AND ("bounding_box"->>'height')::numeric > 0
      AND ("bounding_box"->>'x')::numeric + ("bounding_box"->>'width')::numeric <= 1
      AND ("bounding_box"->>'y')::numeric + ("bounding_box"->>'height')::numeric <= 1
    ELSE false END
  )
);
