import type { ReactNode } from "react";
import type { FeaturePage, FeatureSlug } from "@/lib/features/pages";
import { AssistantHero, AssistantPanels, AssistantTop } from "./ai-assistant";
import { DataStudioHero, DataStudioPanels } from "./data-studio";
import { DissertationHero, DissertationPanels } from "./dissertation-builder";
import { ManuscriptHero, ManuscriptPanels } from "./manuscript-builder";
import { ProtocolHero, ProtocolPanels, ProtocolTop } from "./protocol-builder";

// The drawn visuals of each feature page: the one under the headline, and the panels that show what the feature does. A page with a top of
// its own (headline, buttons and first drawing together) gives it as Top.
type Part = (props: { page: FeaturePage }) => ReactNode;
export const FEATURE_VISUALS: Record<FeatureSlug, { Hero: () => ReactNode; Panels: Part; Top?: Part }> = {
  "protocol-builder": { Top: ProtocolTop, Hero: ProtocolHero, Panels: ProtocolPanels },
  "data-studio": { Hero: DataStudioHero, Panels: DataStudioPanels },
  "dissertation-builder": { Hero: DissertationHero, Panels: DissertationPanels },
  "manuscript-builder": { Hero: ManuscriptHero, Panels: ManuscriptPanels },
  "ai-assistant": { Top: AssistantTop, Hero: AssistantHero, Panels: AssistantPanels },
};
