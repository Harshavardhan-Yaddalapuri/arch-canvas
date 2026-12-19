export type Lang = "ts" | "tsx" | "js" | "python";

export type Span = {
  path: string;
  startLine: number;
  endLine: number;
};

export type Evidence = Span & {
  token: string;
};

export type ImportFact = {
  specifier: string;
  span: Span;
  token: string;
};

export type DefinitionFact = {
  name: string;
  kind: string;
  span: Span;
  token: string;
};

export type RouteFact = {
  method: string;
  path: string;
  framework: string;
  span: Span;
  token: string;
  prefixUnresolved?: boolean;
  prefixEvidence?: Span[];
};

export type StoreFact = {
  name: string;
  kind: string;
  access: "read" | "write" | "define";
  span: Span;
  token: string;
};

export type ExternalFact = {
  host: string;
  client: string;
  span: Span;
  token: string;
};

export type QueueFact = {
  name: string;
  kind: string;
  role: "publish" | "consume";
  span: Span;
  token: string;
};

export type FileFacts = {
  path: string;
  lang: Lang;
  imports: ImportFact[];
  definitions: DefinitionFact[];
  routes: RouteFact[];
  stores: StoreFact[];
  externals: ExternalFact[];
  queues: QueueFact[];
  error?: string;
};

export type NodeKind = "module" | "route" | "store" | "external" | "queue" | "package";

export type EdgeKind =
  | "imports"
  | "handles"
  | "reads"
  | "writes"
  | "calls"
  | "publishes"
  | "consumes";

export type GraphNode = {
  id: string;
  kind: NodeKind;
  label: string;
  groupId?: string;
  files: string[];
  evidence: Evidence[];
  prefixUnresolved?: boolean;
  prefixEvidence?: Evidence[];
};

export type GraphEdge = {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  weight: number;
  evidence: Evidence[];
};

export type GraphMeta = {
  owner: string;
  repo: string;
  sha: string;
  skipped?: string[];
  nodeCap?: number;
  capped?: boolean;
};

export type Graph = {
  meta: GraphMeta;
  nodes: GraphNode[];
  edges: GraphEdge[];
  errors: { path: string; message: string }[];
};

export type LayoutBox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type Layout = {
  nodes: Record<string, LayoutBox>;
  fallback?: boolean;
};

export type BundledRepoId = "fastapi" | "hono" | "fastify" | "flask";

export type ManifestRepo = {
  id: BundledRepoId;
  owner: string;
  repo: string;
  sha: string;
  license: string;
  licenseNotice: string;
};

export type Manifest = {
  repos: ManifestRepo[];
};

export type LabelEdge = {
  from: string;
  to: string;
  kind: EdgeKind;
  note: string;
};

export type RepoLabels = {
  repo: BundledRepoId;
  sha: string;
  files: string[];
  modules: string[];
  edges: LabelEdge[];
};

export type WorkerParseRequest = {
  type: "parse";
  files: { path: string; source: string }[];
};

export type WorkerFactsResponse = {
  type: "facts";
  files: FileFacts[];
};

export type WorkerErrorResponse = {
  type: "error";
  message: string;
};

export type WorkerResponse = WorkerFactsResponse | WorkerErrorResponse;
