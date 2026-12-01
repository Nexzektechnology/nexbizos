# Android and Windows POS apps

## Windows

Extract the entire `NEXBIZOS-Windows-x64.zip` archive to a writable folder and run `NEXBIZOS.exe`. The package includes the Node runtime and opens checkout in an Edge application window. It starts a local server when NEXBIZOS is not already running on port 3100. Business records are stored in the package folder's `.data` directory. Keep that folder when upgrading. An existing installation's accounts need their existing database or a private backup transfer.

To connect the Windows client to a hosted business server, create `server-url.txt` beside `NEXBIZOS.exe` containing that server's HTTPS origin. The launcher then opens the hosted workspace. This package is an unsigned x64 Windows launcher with a bundled local server. Windows code signing and a managed installer remain release tasks.

## Android

The Android APK supports Android 8 and newer. It is development-signed for testing and direct installation. On first launch, enter the HTTPS origin of the deployed NEXBIZOS business server. Sign in with an account belonging to that server. Multiple Android and Windows devices can use the same server and tenant accounts. The app enforces HTTPS and rejects invalid certificates. Production signing, device testing and app-store publication remain release tasks.

The Android client connects to a running server. The local computer's loopback address is available only on that computer. Configure the Docker host and HTTPS domain before connecting other devices.

## Install from a browser

The same app can also be installed from compatible Android Chrome and Windows Edge browsers through **Install app**. A web app manifest supplies icons and a standalone checkout window. The service worker caches public application assets. Business records and API responses remain on the business server. A basket can survive page reloads within the same browser session, scoped to the signed-in business and user.

## Scanners and checkout

USB and Bluetooth scanners in keyboard mode can enter a product barcode or SKU in checkout's scan field. Configure the scanner to append Enter. Each code must identify one product. Existing products without a barcode continue to work with their SKU. Configure barcodes in the product editor. Touch controls and terminal mode support smaller screens. Checkout records cash received and change given. Card acquiring and banking-terminal payment applications require their provider's integration.

## Receipt configuration

Open **Settings → Receipt configuration** on each device. Choose 58, 76 or 80 mm roll paper, A4, A5, US Letter or custom dimensions. Configure margins, font size, business heading, address, contact details, tax-registration label and footer. Choose whether to show the platform logo, customer, SKU and return history. Preview the sample before saving. Settings belong to the business on the current device.

The printer driver or Android print service determines which paper sizes and printer features are available. Select matching paper in the print dialog and disable browser print headers and footers where applicable. Android uses its system print framework. A compatible print-service plugin may be needed for the printer. Some integrated printers expose only a proprietary SDK and need a device-specific adapter. Cash drawers, direct ESC/POS commands, cutting and fiscal printers require the corresponding hardware interface.

## Build and verification

Run `powershell -ExecutionPolicy Bypass -File scripts/build-apps.ps1` on Windows with Node 24+, the .NET Framework C# compiler, JDK 21 and Android SDK build tools and platform installed. The script builds the Windows executable, bundles application source and the official Node runtime with its license, compiles the Android client and verifies the APK signature. Android development signing material stays in the ignored `.data/android-signing` directory. Keep it private and backed up for consistent test updates.

Generated binaries are under `output/apps`, with SHA-256 checksums. They are excluded from source commits. Hardware compatibility needs verification on the intended devices and printers. Automated tests cover checkout integrity, code uniqueness and receipt configuration. Server and Docker checks remain part of GitHub verification.
