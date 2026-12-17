# CLAUDE.md: WebTAK-Plugin-VideoViewer

Facts the code can't show. Features, security notes and install steps: README.md.

## Framework
Plugin work follows the TAK-Template-AgentWorkspace framework: its root CLAUDE.md plus
`templates/claude/CLAUDE.infra.md` (WebTAK front-end + TAK Server host). Run the
template's secret-scan preflight and stage files by name before every commit.

## Build environment
- Plain JS, no npm dependencies. Node with `node --test` support.
- `npm test` runs `test/*.test.mjs`; `node build.js` rebuilds
  `dist/webtak-video-viewer.plugin.js` (committed, so rebuild it after any change under
  `plugin/`).
- `demo/standalone.html` exercises the engine without WebTAK.
- hls.js is pinned with an SRI hash (`HLS_JS_VERSION` / `HLS_JS_CDN_INTEGRITY` in
  `plugin/src/config.js`); change both together (README has the command).

## Versioning
- `"version"` in `plugin/plugin.json`. Bump PATCH only unless Jon asks otherwise.

## Never run without Jon asking
- `install.sh` on any real TAK Server (it edits WebTAK's extracted app and manifest).
- Anything that pushes or tags.
- Never commit `.takvv-deploy.env`, Restreamer API keys, or real hostnames: code, docs and
  the demo use placeholders (`restreamer.example.org`). Keys are never baked into the bundle.

## Done means
- `npm test` passes and `node build.js` has refreshed `dist/` for any `plugin/` change.
- Secret-scan preflight clean.
