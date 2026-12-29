import { BearerCatalogAdapter } from "./BearerCatalogAdapter";

export class AtlasCloudAdapter extends BearerCatalogAdapter {
  readonly type = "atlascloud";
  readonly displayName = "Atlas Cloud";
}
