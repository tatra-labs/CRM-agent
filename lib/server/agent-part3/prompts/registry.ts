import type { AgentId } from "@/lib/server/agent-part3/types";

import { getCypherDomainPackTatraV1 } from "@/lib/server/agent-part3/domain-packs/cypher-tatra";
import { getSqlDomainPackTatraV1 } from "@/lib/server/agent-part3/domain-packs/sql-tatra";
import {
  clarifierSkeletonV1,
  cypherSkeletonV1,
  referralSkeletonV1,
  semanticExtractorSkeletonV1,
  sessionSummarizerSkeletonV1,
  sqlSkeletonV1,
  supervisorSkeletonV1,
  tcrcManagementSkeletonV1,
} from "@/lib/server/agent-part3/prompts/skeletons";

export type PromptAgentKeyPart3 =
  | AgentId
  | "session_summarizer"
  | "semantic_extractor";

export type PromptTemplatePart3 = {
  agentId: PromptAgentKeyPart3;
  version: string;
  skeleton: string;
  domainPack?: string;
  active: boolean;
};

const registry: PromptTemplatePart3[] = [
  {
    agentId: "supervisor",
    version: "supervisor_v1",
    skeleton: supervisorSkeletonV1,
    active: true,
  },
  {
    agentId: "question_clarifying",
    version: "clarifier_v1",
    skeleton: clarifierSkeletonV1,
    active: true,
  },
  {
    agentId: "sql_querying",
    version: "sql_v1",
    skeleton: sqlSkeletonV1,
    domainPack: getSqlDomainPackTatraV1(),
    active: true,
  },
  {
    agentId: "cypher_querying",
    version: "cypher_v1",
    skeleton: cypherSkeletonV1,
    domainPack: getCypherDomainPackTatraV1(),
    active: true,
  },
  {
    agentId: "referral",
    version: "referral_v1",
    skeleton: referralSkeletonV1,
    active: true,
  },
  {
    agentId: "tcrc_management",
    version: "tcrc_management_v1",
    skeleton: tcrcManagementSkeletonV1,
    active: true,
  },
  {
    agentId: "session_summarizer",
    version: "session_summarizer_v1",
    skeleton: sessionSummarizerSkeletonV1,
    active: true,
  },
  {
    agentId: "semantic_extractor",
    version: "semantic_extractor_v1",
    skeleton: semanticExtractorSkeletonV1,
    active: true,
  },
];

export function getActivePromptTemplatePart3(
  agentId: PromptAgentKeyPart3,
): PromptTemplatePart3 {
  const t = registry.find((row) => row.agentId === agentId && row.active);
  if (!t) {
    throw new Error(`No active prompt template for agent: ${agentId}`);
  }
  return t;
}

export function listPromptTemplatesPart3(): PromptTemplatePart3[] {
  return [...registry];
}
