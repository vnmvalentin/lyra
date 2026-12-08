import { t } from '@/i18n';
import { Popup } from '@/plugins/music-together/element';
import { ElementFromHtml } from '@/plugins/utils/renderer';

import { createJoinRow } from './controls';
import { createStatus } from './status';

import IconMusicCast from '../icons/music-cast.svg?raw';

export type SettingPopupProps = {
  onHost: () => void;
  onJoin: (id: string) => void;
};
export const createSettingPopup = (props: SettingPopupProps) => {
  const status = createStatus({ users: false });
  status.setStatus('disconnected');
  const join = createJoinRow(props.onJoin);

  const result = Popup({
    data: [
      {
        type: 'custom',
        element: status.element,
      },
      {
        type: 'divider',
      },
      {
        id: 'music-together-host',
        type: 'item',
        icon: ElementFromHtml(IconMusicCast),
        text: t('plugins.music-together.menu.host'),
        onClick: props.onHost,
      },
      {
        type: 'divider',
      },
      {
        type: 'custom',
        element: join.element,
      },
    ],
    anchorAt: 'bottom-right',
    popupAt: 'top-right',
  });

  return {
    ...status,
    ...result,
    clearJoin: join.clear,
  };
};
