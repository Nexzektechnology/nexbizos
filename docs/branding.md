# NEXBIZOS brand guidelines

## Identity and voice

| Use | Approved copy |
| --- | --- |
| Product name and wordmark | NEXBIZOS |
| Full descriptor | The Unified Business Operating System |
| Short public descriptor | The Operating System for Business. |
| Primary tagline | Your entire business. One intelligent system. |
| Secondary tagline | Sell. Manage. Automate. Grow. |
| Brand promise | Everything your business needs. One intelligent system. |
| Company endorsement | A Nexzek Technology product. |

**NEX** stands for the next generation of connected business. **BIZ** stands for business. **OS** stands for operating system. Together, NEXBIZOS means Next-Generation Business Operating System.

Use `NEXBIZOS` for the platform, metadata and wordmark. Use `NexBizOS` within module and edition names such as NexBizOS Commerce and NexBizOS Retail. Use `NEXBIZOS INTELLIGENCE` and `NEXBIZOS AUTOPILOT` in formal feature headings. Shorten to Intelligence and Autopilot in navigation with clear platform context.

Write in direct, practical language. Lead with what a business owner can do and use numbers only when the product can explain their source, period and scope. Name actions by their effect, such as **Draft purchase order** and **Review payment reminders**.

## Logo

The geometric N pairs a continuous rising form with a detached terminal. It represents business modules working within one operating system and information moving between them. The custom wordmark is supplied as outlines so it reproduces without a font dependency.

| Asset | Placement |
| --- | --- |
| Primary lockup | Light surfaces, product materials and onboarding where there is room for the full name |
| Reverse lockup | Midnight Navy or an equally dark solid surface |
| Mono lockup | Single-ink reproduction and constrained print applications |
| Standalone N | Sidebar, compact headers and branded surfaces with an established product context |
| Favicon | Browser tabs. Use the simplified small-size N included in the SVG and ICO |
| App and social artwork | Standard 192 and 512 px, maskable 512 px, Apple touch icon and square social avatar |
| Loading SVG | Compact loading indicator. Provide a visible or programmatically announced status and keep the reduced-motion behaviour when integrating the artwork |

Keep a clear area of at least one quarter of the symbol height around the artwork. Use the horizontal lockup at 144 CSS pixels or wider, and the standalone split N at 24 CSS pixels or wider. Use the favicon variant for smaller placements. Keep the artwork proportional and choose the reverse or mono rendition for the intended surface. Keep the mark clear of busy imagery and effects.

Give a standalone linked logo an accessible name such as **NEXBIZOS home**. Treat an accompanying icon as decorative when visible text already labels the link.

## Colour and typography

| Colour | Value | Role |
| --- | --- | --- |
| Midnight Navy | `#101827` | Dark surfaces and primary ink |
| Electric Blue | `#2563EB` | Primary brand colour and action emphasis |
| Cloud White | `#F8FAFC` | Light surfaces and reverse type |
| Intelligence Teal | `#14B8A6` | Intelligence, automation, success and positive insights |

Use the [semantic tokens](../brand/tokens.css) for interface text, actions, focus and intelligence across both themes. Use dark teal text on light surfaces and light teal text on dark surfaces. Pair status colour with a label or icon and test focus rings against adjacent surfaces. Use Segoe UI or the platform system sans for product text, with tabular numerals for comparable figures. Allow labels to wrap and preserve legibility under zoom and across desktop, tablet and mobile layouts.

## Asset maintenance

[brand.json](../brand/brand.json) is the source for approved brand copy, core colours and relative asset paths. The stylesheet supplies accessible interface shades for the chosen theme. The [artwork builder](../scripts/build_brand.py) regenerates the production files from the master symbol and wordmark geometry. It requires Python, Pillow and ReportLab. The PDF uses Segoe UI and accepts a font directory via `--font-dir` with `segoeui.ttf`, `segoeuib.ttf` and `seguisb.ttf`.

Run `python scripts/build_brand.py` from the repository root to refresh the artwork and guide together.
