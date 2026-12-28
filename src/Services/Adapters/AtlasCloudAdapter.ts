import { OpenAICompatibleAdapter } from "./OpenAICompatibleAdapter";

export class AtlasCloudAdapter extends OpenAICompatibleAdapter {
  readonly type = "atlascloud";
  readonly displayName = "Atlas Cloud";
}
