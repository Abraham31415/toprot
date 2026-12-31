import type { ReactNode } from "react";
import type { FeaturePage, FeatureSlug } from "@/lib/features/pages";
import { AssistantHero, AssistantPanels } from "./ai-assistant";
import { DataStudioHero, DataStudioPanels } from "./data-studio";
import { DissertationHero, DissertationPanels } from "./dissertation-builder";
import { ManuscriptHero, ManuscriptPanels } from "./manuscript-builder";
import { ProtocolHero, ProtocolPanels } from "./protocol-builder";

// The drawn visuals of each feature page: the one under the headline, and the panels that show what the feature does.
export const FEATURE_VISUALS: Record<FeatureSlug, { Hero: () => ReactNode; Panels: (props: { page: FeaturePage }) => ReactNode }> = {
  "protocol-builder": { Hero: ProtocolHero, Panels: ProtocolPanels },
  "data-studio": { Hero: DataStudioHero, Panels: DataStudioPanels },
  "dissertation-builder": { Hero: DissertationHero, Panels: DissertationPanels },
  "manuscript-builder": { Hero: ManuscriptHero, Panels: ManuscriptPanels },
  "ai-assistant": { Hero: AssistantHero, Panels: AssistantPanels },
};
