-- The app is renamed from Apply Radar to Blipfer. Updates the name in the
-- DB-backed pages; works on edited rows too (it replaces the name, not the text).

-- The privacy policy says once that the app was renamed, for people who know the old name.
UPDATE "pages"
SET "body" = replace("body", 'Apply Radar is a small, free project', 'Blipfer (formerly Apply Radar) is a small, free project')
WHERE "slug" = 'privacy';

-- A changed policy gets a new date.
UPDATE "pages"
SET "body" = regexp_replace("body", '_Last updated: [^_\n]*_', '_Last updated: 7 December 2026_')
WHERE "slug" IN ('privacy', 'terms') AND "body" LIKE '%Apply Radar%';

-- Every other mention. "(formerly Apply Radar)" is kept.
UPDATE "pages"
SET "title" = replace("title", 'Apply Radar', 'Blipfer'),
    "body" = replace(
      replace(replace("body", '(formerly Apply Radar)', '(formerly @@OLD@@)'), 'Apply Radar', 'Blipfer'),
      '(formerly @@OLD@@)', '(formerly Apply Radar)'),
    "updated_at" = CURRENT_TIMESTAMP
WHERE "title" LIKE '%Apply Radar%' OR "body" LIKE '%Apply Radar%';
