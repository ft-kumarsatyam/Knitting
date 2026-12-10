// Universal identifiers of the agent objects (docs/AGENT_CONTRACT.md section 6). Kept apart from
// universal-identifiers.ts, which belongs to the CRM data model.
export const AGENT_OBJECT_IDS = {
  agentRun: '31953751-ce4b-48eb-b0ab-6a719ae22189',
  agentStep: '970c4f1b-a92b-49e7-9c11-0054a096faf4',
  agentControl: '607908ff-38b1-4c09-bde0-aef1747bb7f0',
  // A draft proposed over MCP, waiting for the app's own check (docs/AGENT_CONTRACT.md section 6).
  agentProposal: '32359f29-85d7-4260-bd27-da9ef8986845',
} as const;

export const AGENT_RUN_FIELD_IDS = {
  name: 'd542a2a4-f98d-4bdd-b206-85b9017970aa',
  source: 'ba6ae755-2ac3-439e-8cf4-c5c8064910c2',
  goal: '7ee74425-feda-4131-bba9-b16e98c8bae1',
  state: 'e709f3d5-bc27-49d2-b096-bac3aa1927a9',
  stepCount: '550be43a-0ba7-4f1f-b04b-02b879f3fc5f',
  maxSteps: 'e395ced3-30b9-4598-9fbc-b04978bf5ab4',
  maxUsd: 'c17dcc53-3b61-42b5-918f-1fced0868fcb',
  costUsd: '8cfc62a2-08a1-4a06-ab39-895e61d217a3',
  note: '7746ff44-440a-4bc5-8c3f-82ff62aae767',
  model: '76372404-8052-4def-aabe-10fc770b5fee',
  promptVersion: 'c50d492f-a060-4324-8481-5a6185d6342c',
  startedAt: '2bcc98d7-45bb-4466-bb40-0c6ffdf3523f',
  finishedAt: '0dda88cc-7d30-4d1f-bf36-a9d7989ce39e',
  steps: '03abb461-adcb-44bb-82d0-35f557e40ad3',
  // Lifecycle (docs/AGENT_CONTRACT.md section 6): which company, the lease, the chain's head.
  companyKey: '8dc9439c-ac3a-4e07-8c92-8065902ffecd',
  leaseUntil: 'a44e10f0-093a-4032-87f2-51a3d047b794',
  heartbeatAt: '4223ea71-bfeb-46e0-a514-a2e773691db7',
  chainHead: '51323be4-2c3c-49bd-8824-db2bc7c41f7a',
  // When the owner asked to cancel. Only cancelRun writes it and finishRun never touches it.
  cancelRequestedAt: '79f1b91f-3cd0-4850-9358-52a59b91a87d',
} as const;

export const AGENT_CONTROL_FIELD_IDS = {
  name: 'bc1dd8ca-66af-4443-af22-c41e3aa4e879',
  stopAll: '323e4fed-611c-4cab-9fff-8e3ce8b48e5c',
  changedAt: '362446c6-041d-41c2-b0a8-750279f8f45a',
  note: 'e595bb63-8409-403a-9f3d-499c25d20107',
} as const;

export const AGENT_STEP_FIELD_IDS = {
  name: 'e7fdb68a-36e4-4141-9d0e-aa538c6323f3',
  stepNumber: 'f21fe3f8-3aa9-43c9-98e5-c0e5e43f0e0c',
  toolName: 'b2f030f0-2c2a-48d6-81fc-980f8470ee1c',
  argumentsSummary: '204ed838-f276-4c68-9567-b70e72fefc4c',
  resultSummary: '4e14d748-94c4-480a-9d8b-74902ca4740f',
  outcome: 'c0231751-6433-4bd5-9cef-83750a5947dc',
  costUsd: '0fbe6e72-381b-4873-a389-8ac292774e03',
  at: 'ac4f325f-5049-4bea-a6dc-783b2583d701',
  run: 'dc32bcd8-3815-490d-a283-212060edc3db',
  // The hash chain: this step's hash and the one before it.
  prevHash: '834022f7-ab6e-4cbe-b356-f7a2aaa965cf',
  hash: '3a33de44-580b-4e49-9d4a-86c5008058bc',
} as const;

export const AGENT_PROPOSAL_FIELD_IDS = {
  name: '2c7fc4e4-741f-4f87-9990-52dffe0f3a6d',
  subject: 'cbe238c6-221c-41f2-b331-4b0d317ce305',
  body: 'db66edf8-8829-4321-8a40-63939c5fd940',
  evidenceIds: '015013a1-3b35-4c42-a072-63dd86247a4e',
  jobOpeningId: '59eca87d-0ae5-4e0a-909e-d9bd907808a5',
  source: 'cba9db0f-6d01-4599-9a62-6d3373744f19',
  runId: 'd7cc990d-f77d-4f57-812e-e6d69b94ea52',
  state: 'b149eb6a-ead4-49d2-9191-5d7ae3a6c9e0',
  reasons: '4b5d80c7-1d1d-4e55-bed6-22eae8d87df4',
  // The detailed reason, for the owner only: the role of the MCP key cannot read it (Part B review M1).
  ownerReasons: '2c65fe84-c72c-4aec-938d-3d787d48a38c',
  draftId: '87101a78-dc22-41d5-a36a-30a42a496fb5',
  contentHash: '2001356a-4d79-4c65-9c35-fef150992a9a',
  checkingAt: '0753fe23-9e40-4736-96e7-f629f5cd1277',
  person: '72bacd02-2837-46ad-8ac8-2d41963e9f63',
  company: '62068f19-4352-44de-8d6e-0cababcdd853',
  // The other ends of the two relations, on the standard person and company objects.
  personProposals: '9263af08-d158-4cdf-9e62-80281e13717f',
  companyProposals: '2f43e665-5e02-4e2e-b50d-ed89310a608c',
} as const;

export const AGENT_OPTION_IDS = {
  sourceApp: 'dac84514-cf63-41ce-8503-2c06de1c2090',
  sourceMcp: 'e9785533-a80a-43a3-a512-993e5740e683',
  stateRunning: '0e57559c-c8c8-48fe-bf62-787a6d3160cf',
  stateDone: '53fa7b6e-357e-4916-8350-45378d5f3a74',
  stateStopped: 'fe8152bd-f5ef-4b48-83df-e8ba83bfd23b',
  stateFailed: '1d48620c-cab5-45cc-9164-a7b993e04e8a',
  stateQueued: '02cf4c97-eeca-4b8c-86d4-2c5d99415456',
  stateCancelled: 'fd7e3971-17f3-49cb-8f6f-8bdcc809c6dc',
  outcomeOk: '148f376d-15b0-4820-b5f5-7cfe247a1152',
  outcomeRefused: 'c3647240-9ad5-4317-bcf9-cbfeda5def1e',
  outcomeError: '1ca7e04b-8f7f-4573-9ea8-507dd1de6366',
  // The "Agent task" kind on aiUsage.
  usageAgent: '412b17a0-0602-4dc4-895b-52e09afbcf68',
  // agentProposal: where it came from, and where it is in its check.
  proposalSourceMcp: '3c461091-da51-4642-b4eb-933542e7b814',
  proposalPending: 'bf0e82f5-b18d-40e5-8dda-20ae34691456',
  proposalChecking: '7de20f89-1f11-41d9-8cfb-d0efc8c1b0b0',
  proposalPromoted: 'd428cce2-f828-40f3-bd74-8cc9b3c495eb',
  proposalRejected: '0e9f152e-29d4-4df5-bdeb-cb954fb2779b',
} as const;
