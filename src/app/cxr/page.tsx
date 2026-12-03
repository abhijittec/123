import type { Metadata } from "next";
import { CxrDemo } from "@/components/cxr/cxr-demo";

export const metadata: Metadata = {
  title: { absolute: "Chest X-ray research demo" },
  description:
    "Research demo that scores 28×28 PneumoniaMNIST samples. Not a medical device and not a diagnosis.",
  applicationName: "Chest X-ray research demo",
  keywords: ["PneumoniaMNIST", "research demo"],
  robots: { index: false, follow: false },
  alternates: { canonical: "/cxr" },
  openGraph: {
    title: "Chest X-ray research demo",
    description:
      "Research demo that scores 28×28 PneumoniaMNIST samples. Not a medical device and not a diagnosis.",
    url: "/cxr",
    siteName: "Chest X-ray research demo",
  },
  twitter: {
    card: "summary",
    title: "Chest X-ray research demo",
    description:
      "Research demo that scores 28×28 PneumoniaMNIST samples. Not a medical device and not a diagnosis.",
  },
};

export default function CxrDemoPage() {
  return <CxrDemo />;
}
