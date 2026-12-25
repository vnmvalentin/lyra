import { t } from '@/i18n';

export type Profile = {
  id: string;
  handleId: string;
  name: string;
  thumbnail: string;
};
export type VideoData = {
  videoId: string;
  ownerId: string;
};
export type Permission = 'host-only' | 'playlist' | 'all';

export const getDefaultProfile = (
  connectionID: string,
  id: string = Date.now().toString(),
): Profile => {
  // the last digits: the first ones are the same for everybody
  const name = `${t('plugins.music-together.internal.guest')} ${id.slice(-4)}`;

  return {
    id: connectionID,
    handleId: `#music-together:${id}`,
    name,
    thumbnail: `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random`,
  };
};
