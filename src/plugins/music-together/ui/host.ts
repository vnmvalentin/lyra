import { t } from '@/i18n';
import { ElementFromHtml } from '@/plugins/utils/renderer';

import { createIdRow, createPermissionRow } from './controls';

import { Popup } from '../element';
import IconOff from '../icons/off.svg?raw';
import { createStatus } from '../ui/status';

import type { Permission } from '../types';

export type HostPopupProps = {
  onCopyId: () => void;
  onPermission: (permission: Permission) => void;
  onClose: () => void;
};
export const createHostPopup = (props: HostPopupProps) => {
  const status = createStatus({ users: true });
  status.setStatus('host');
  const id = createIdRow(props.onCopyId);
  const permission = createPermissionRow(props.onPermission);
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
        element: id.element,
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
        id: 'music-together-close',
        icon: ElementFromHtml(IconOff),
        text: t('plugins.music-together.menu.close'),
        onClick: props.onClose,
      },
    ],
    anchorAt: 'bottom-right',
    popupAt: 'top-right',
  });

  return {
    ...status,
    ...result,
    setId: id.setId,
    setPermission: permission.setPermission,
  };
};
