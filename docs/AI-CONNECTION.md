# AI Connection (experimental)

The static runner accepts one JSON object with tool and input fields, executes on explicit user action, and returns a JSON envelope with protocol, tool, ok and result or error. No AI, server, API key or MCP is embedded. The catalog is the public discovery contract; the single Skill points to it. Scripts reuse the isolated Script Studio fast Worker, with optional verified virtual input files and a 30-second deadline. Console output is bounded; use disp or print for numeric values. MRAC reuses the existing model and Worker with its existing numerical limits. Results are sampled for transport, retaining endpoints; they are not a substitute for full-resolution analysis. SISO integration is deferred until the application interface is revised. Do not claim scientific validation from this integration. Requests and results are not sent to a service by this page. Review inputs before executing and share results with external agents only intentionally.

New tools must expose relevant, nonredundant specialized capabilities, reuse existing algorithms, document stable input/output contracts, units, limits and examples, and include reproducible tests. Generic numerical work should use Script Studio rather than duplicate tools. Update the catalog rather than the Skill when tools change.

## Environment prerequisites

The Skill checks execution capabilities before fetching the catalog: an authorized artifact download with Node.js and file handoff, or interactive browser control. Static browsing alone cannot execute EEVL. If neither route is available, report the limitation and offer manual execution without fetching further documentation or generating payloads unless the user accepts. This reduces avoidable token consumption; it does not guarantee measured token savings or successful execution.

## Optional computational artifact route

The EEVL computational modules workflow packages the original MRAC model and Script Studio computational modules listed by the offline inventory on every main push and PR (PR artifacts are for testing only). The Script Studio artifact additionally contains local browser-rendering dependencies for figure exports; no new numerical algorithms are included. Use the catalog's computationalArtifact contract and runtime-manifest.json to identify the exact source commit. Artifacts expire after 90 days; if the current main artifact is unavailable, use the browser route. Download requires an authorized GitHub connector and an environment that supports file handoff and Node.js >=22. The browser remains public and requires no login. Script Studio headless execution is experimental: it reuses the existing Node test harness, validated translator, runtime and conductor, without a browser. It accepts trusted MATLAB-like scripts through stdin JSON, not JavaScript, and returns bounded console output, generated data files and errors; no interactive figures or arbitrary host files in the numerical command. Run in an isolated no-network environment with Node >=22.13 permission mode, read access only to the extracted package, string code generation disabled, memory limit and external 30-second timeout. This is not a sandbox for hostile scripts. The browser remains the route for untrusted scripts and interactive figures. The workflow tests matrix multiplication, summation, eigenvalues and rejected inputs. New functions in existing modules are automatically included; new dependencies must be included in the offline manifest and pass package tests. No algorithms are copied into AI Connection. The workflow checks the default MRAC sample count, finite series and final tracking error; this is a regression smoke test, not scientific validation. The local artifact exposes full-resolution arrays; browser sampling is a separate contract.

## Figure exports

Use `exportgraphics(gcf,'figures/curve.svg')` or PNG with `'Resolution',300`. The browser runner returns metadata and download links. For local automation use the catalog's browserArtifact command from the extracted package, with a new output directory and trusted code. This command uses the same Worker and renderer as the browser, including Plotly and the original SVG-to-PNG conversion; only a loopback static server is started. No external network is needed; enforce isolation externally. Node numerical command refuses exports rather than silently dropping them. Export limit 20 MiB per image and 40 MiB per run. Optional verified Base64 input files; no arbitrary host file access. Browser output filenames are relative, and the local adapter does not overwrite existing files. The workflow checks SVG text and PNG dimensions/DPI; further visual comparisons remain experimental.

## Universal file transport (foundation)

See [FILE-PROTOCOL.md](FILE-PROTOCOL.md) for the shared eevl-files/1 bundle and virtual store. Optional input.files and result.fileBundle are now implemented. The trusted local fileArtifact command supports direct binary files and a strict uncompressed STORE ZIP subset. See the catalog and FILE-PROTOCOL.md. Browser-independent graphics rendering remains pending.

## Browser-independent SVG (initial subset)

The numerical adapter now renders static Cartesian 2D SVG via the shared `assets/js/graphics/cartesian-svg.js` renderer and Studio's existing `buildPlot` normalization. Supports line, stairs and simple scatter, linear/log axes, explicit ranges, basic grid/labels/legend and subplots. Unsupported markers, 3-D, polar, dual axes, equal aspect, minor grid, text annotations, bars, contours and PNG are rejected rather than omitted. SVG is returned through the same verified file bundle and local binary/ZIP transport. Browser renderer remains unchanged and is the full-featured route; visual equivalence is not claimed. PNG rasterization without a browser is still pending. Package CI checks real script export and rejects PNG explicitly.

## Browser parfor subset

The browser route supports the restricted numerical parfor subset through Studio,
including per-loop worker counts (default two) and cancellation of child Workers. See [SCRIPT-PARFOR.md](SCRIPT-PARFOR.md).
The numerical Node command reports unavailable parallel execution explicitly; it
does not skip the loop. No new redundant tool or automatic parallelism is added.
