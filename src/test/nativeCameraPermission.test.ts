import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// R90-22: the POS barcode scanner (BarcodeScannerDialog, html5-qrcode →
// getUserMedia) needs the camera declared in both native shells, otherwise
// Android silently denies the WebView request and iOS terminates the app.
// These are configuration files: asserting their content IS the contract.
describe("native camera permission for the barcode scanner", () => {
  it("Android declares CAMERA and keeps the camera optional", () => {
    const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
    expect(manifest).toContain('<uses-permission android:name="android.permission.CAMERA" />');
    expect(manifest).toMatch(/<uses-feature android:name="android\.hardware\.camera" android:required="false" \/>/);
  });

  it("iOS carries a French NSCameraUsageDescription", () => {
    const plist = readFileSync("ios/App/App/Info.plist", "utf8");
    expect(plist).toMatch(/<key>NSCameraUsageDescription<\/key>\s*<string>[^<]*codes-barres[^<]*<\/string>/);
  });
});
