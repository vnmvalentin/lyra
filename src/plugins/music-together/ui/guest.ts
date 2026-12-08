import { t } from '@/i18n';
import { ElementFromHtml } from '@/plugins/utils/renderer';

import { createPermissionRow } from './controls';

import { Popup } from '../element';
import IconOff from '../icons/off.svg?raw';
import { createStatus } from '../ui/status';

export type GuestPopupProps = {
  onDisconnect: () => void;
};
export const createGuestPopup = (props: GuestPopupProps) => {
  const status = createStatus({ users: true });
  status.setStatus('guest');
  // shows what the host allows; only the host can change it
  const permission = createPermissionRow();
  permission.setPermission('playlist');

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
        type: 'custom',
        element: permission.element,
      },
      {
        type: 'divider',
      },
      {
        type: 'item',
        id: 'music-together-disconnect',
        icon: ElementFromHtml(IconOff),
        text: t('plugins.music-together.menu.disconnect'),
        onClick: props.onDisconnect,
      },
    ],
    anchorAt: 'bottom-right',
    popupAt: 'top-right',
  });

  return {
    ...status,
    ...result,
    setPermission: permission.setPermission,
  };
};
