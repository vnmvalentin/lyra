import { t } from '@/i18n';
import { getSongInfo } from '@/providers/song-info-front';

import { lyricsStore, retrySearch } from '../store';

interface ErrorDisplayProps {
  error: Error;
}

// prettier-ignore
export const ErrorDisplay = (props: ErrorDisplayProps) => {
  return (
    <div style={{ 'margin-bottom': '5%' }} title={props.error.message}>
      <p
        style={{
          'margin': '1em 0 0',
          'color': 'var(--ly-muted, #aaa)',
          'font-size': '15px',
          'line-height': '1.5',
          'white-space': 'pre-line',
        }}
      >
        {t('plugins.synced-lyrics.errors.fetch')}
      </p>

      <yt-button-renderer
        data={{
          icon: { iconType: 'REFRESH' },
          isDisabled: false,
          style: 'STYLE_DEFAULT',
          text: {
            simpleText: t('plugins.synced-lyrics.refetch-btn.normal'),
          },
        }}
        onClick={() => retrySearch(lyricsStore.provider, getSongInfo())}
        style={{
          'margin-top': '1em',
          'width': '100%',
        }}
      />
    </div>
  );
};
