# Header Value priority — design QA

final result: passed

Evidence images are generated locally under the ignored `artifacts/` directory. Captures show the pre-release 0.1.2 label; 0.1.3 changes only the version label after this UI verification.

## Evidence and state

- Source visual truth: `artifacts/value-priority/approved.png` (1499 × 1050 raster).
- Implementation: `artifacts/value-priority/implementation.jpg` (600 × 394 pixels; 600 × 394 CSS px, capture density 1).
- Route: `http://127.0.0.1:5173/tests/browser/header-value-preview.html` (isolated tab-memory data).
- State: Chinese; five headers, three enabled; second long Value expanded, first disabled and collapsed. Same sample values as the concept. Existing app brand/navigation retained.
- Full-view comparison: `artifacts/value-priority/comparison.jpg` (1256 × 460 capture viewport). Source popup crop normalized from approximately 1434 physical pixels to 600 CSS pixels; surrounding concept caption excluded. Implementation remains at 1:1 CSS scale.
- Focused fields comparison: `artifacts/value-priority/comparison-fields.jpg` (1224 × 200). Both source and implementation appear in the same capture; reviewed column hierarchy, head/tail preview, wrapping and controls.

## Findings and iteration history

- Resolved P2: preliminary 100px Key track truncated even `x-swimlane`. Increased to 120px while keeping Value as the flexible dominant track. Final capture shows the full common Key.
- Resolved P2: first combined comparison (`artifacts/value-priority/comparison-before.jpg`) showed a 60px expanded row and unnecessarily loose text leading. Reduced expanded leading from 24px to 20px and maximum field height from 80px to 68px. Final rows measure 32 / 52 / 32 / 32 / 32px. Three visible lines maximum; extra content scrolls inside the field.
- Resolved P2: initial break-all wrapping split words despite natural hyphen boundaries. Use normal word breaking with overflow-wrap:anywhere for unbroken tokens. Final comparison shows a clean break after `reconciliation-`.
- No outstanding P0/P1/P2 findings in the final full-view and focused comparisons.

## Fidelity surfaces

- Fonts/typography: retained existing local UI and monospace fonts; Value is darker and uses 12px/20px text. Key is secondary. Long values display their beginning and final 10 characters while collapsed; actual textarea and copied value remain complete.
- Spacing/layout: 600px popup, 120px Key track, flexible Value, existing 104px row-action group. Ordinary rows remain 32px; two-line expanded row is 52px. Slightly taller than the concept's illustrative row to retain accessible copy/full-editor controls and existing production shell spacing; accepted. Header and navigation styling unchanged.
- Colors/tokens: existing white/light-gray/orange system retained; alternating continuous rows, warm focus state and muted disabled text. Disabled text remains legible and selectable. Focus underline retained intentionally from existing editable fields.
- Image/assets: reused the existing production brand and lucide icons. No new raster assets, remote fonts or illustrative replacements added to the product. Screenshot JPEG artifacts are QA evidence only.
- Copy/content: labels, counts and example values match the approved scenario. Concept annotation is excluded from product UI. New controls have Chinese/English accessible names. Existing full-editor and inline-copy actions retained for very long values.

## Validation

- `npm run check`: 199 tests passed, TypeScript/production build, build validation and release text scan passed.
- Language/Header fixture: 82 checks passed, including real PopupTools rendering, growing input expansion, full-value autosave/copy, invalid multiline draft retention, Escape, disabled read-only access, language preservation, 18 tools at 600px and content overflow checks.
- Environment fixture: all 12 groups passed, including pending Header flush, environment isolation, invalid-draft barriers, disabled row/module state, deletion cancellation and restoration.
- Rendered preview console warnings/errors: none returned.
- Browser evidence: `artifacts/value-priority/browser-regression.txt`.
- This change was checked in the in-app browser; no new claim of native MV3 network verification. Network engine unchanged.

## Implementation checklist

- [x] Shared 600px popup width and relevant browser width expectations updated.
- [x] Value-first columns, display-only truncation, inline edit/view, raw-value copy.
- [x] Autosave and validation preserved; disabled rows remain read-only.
- [x] Full-view and focused visual comparisons repeated after density fixes.
- [x] Production build and scoped browser regressions passed.

## Follow-up polish / open questions

None blocking. Generated concept imagery is an approximate visual direction; original production branding and compact controls take precedence over synthetic icon variations.
