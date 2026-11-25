/** Feature Pack 侧栏贡献（@internal） */
export type PackSidePanelContribution = {
  id: string;
  label: string;
};

export type PackContributions = {
  sidePanels?: PackSidePanelContribution[];
  /** true → 加载 pack 内 `extension/extension.json` */
  extension?: boolean;
  /** true → 加载 pack 内 `hooks/hooks.json` */
  hooks?: boolean;
};

export type PackManifest = {
  id: string;
  displayName: string;
  version: string;
  engines?: { ciro?: string };
  contributions?: PackContributions;
};

export type PackListItem = {
  id: string;
  displayName: string;
  version: string;
  enabled: boolean;
  /** Pack 级 Trust（官方启用即 true；社区须显式 trust） */
  trusted: boolean;
  official: boolean;
  installPath: string;
  compatible: boolean;
  incompatibilityReason?: string;
  contributions: {
    sidePanels: PackSidePanelContribution[];
    extension: boolean;
    hooks: boolean;
  };
};

export type PacksListResponse = {
  packs: PackListItem[];
  contributions: {
    sidePanels: Array<PackSidePanelContribution & { packId: string }>;
  };
};

/** git marketplace 索引（仓根 `ciro-pack-marketplace.json`） */
export type PackMarketplaceFile = {
  name: string;
  owner?: { name?: string };
  packs: Array<{
    name: string;
    source: string;
    description?: string;
  }>;
};
