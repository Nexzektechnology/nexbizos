# Application integration and deployment

The official platform name is **NEXBIZOS**. The historical working name, **Nexzek Business OS**, is recorded here for migration searches. Nexzek Technology is the company attribution.

## Migration sequence

1. Record the current repository state and identify its test, lint, type-check and production build commands. Document baseline failures before editing. Review the original constitution and carry forward its existing guarantees.
2. Inventory display names, metadata, app shell, login, onboarding, dashboard, sidebar, mobile headers, favicons, manifests, emails, environment examples, fixtures, documentation and deployment references. Trace which occurrences are public copy and which participate in identity, routing or integrations.
3. Map the [central brand configuration](../brand/brand.json) to the app's existing configuration and asset systems. Apply [semantic tokens](../brand/tokens.css) through the established design system and keep existing components and layouts where they serve current workflows. Resolve each asset path relative to the brand directory before mapping it through the application build.
4. Update display copy and assets. Use the provided favicons and icon sizes in the existing manifest and native export flow where applicable. Keep installed app identity, manifest IDs and start URLs stable unless a separate change has a tested migration plan.
5. Publish through the existing deployment pipeline. Keep database, tenant data, auth issuer and audience, package names, URL routes, deployment environments, sender identity, analytics identifiers and infrastructure stable while changing display branding. Review any proposed identifier change for migration, compatibility and rollback before adopting it.

## Release verification

- Run the repository's tests, lint, type checks and production build. Compare outcomes with the baseline.
- Verify login, onboarding, navigation and core workflows on desktop, tablet and mobile in supported themes. Capture both themes where available. Exercise a tenant-scoped authorized flow and a denied cross-tenant flow, and verify financial and inventory totals against the baseline.
- Check browser titles, icons, installed-app appearance and notification templates. Ensure missing support or website values leave links hidden until verified product values are configured.
- Search for old display names and spelling variants. Record any identifiers retained for compatibility, with their locations and reason.
- Use the existing release mechanism to roll back presentation changes if needed. Record modified files, preserved capabilities, new assets, checks, residual legacy names and the next implementation milestone.
