import type { Metadata } from "next";
import { coachConfig } from "@/lib/coach-config";
import { CoachScreen } from "./coach-screen";

export const metadata: Metadata = {
  title: "Coach",
  description: "A weekly training plan made from your player card, with every drill shown in 3D.",
};

export default function CoachPage() {
  // Read when the site is built: adding the Azure settings takes a new deploy, as any setting does.
  return <CoachScreen chat={coachConfig() !== null} />;
}
