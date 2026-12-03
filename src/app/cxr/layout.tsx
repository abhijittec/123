import type { Viewport } from "next";

export const viewport: Viewport = {
  themeColor: "#f1f5f9",
  width: "device-width",
  initialScale: 1,
  colorScheme: "light",
};

export default function CxrLayout({ children }: { children: React.ReactNode }) {
  return children;
}
