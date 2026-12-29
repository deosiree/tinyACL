import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Can } from './Can';
import { useAuthStore } from '../stores/auth';

describe('Can component (ACL)', () => {
  afterEach(() => {
    cleanup();
    useAuthStore.setState({ user: null, features: {} });
  });

  it('checks resource-instance allowed_actions', () => {
    render(
      <Can actions={['read', 'share']} action="share">
        <button>分享</button>
      </Can>,
    );
    expect(screen.getByText('分享')).toBeTruthy();

    cleanup();
    render(
      <Can actions={['read']} action="delete" fallback={<span>不可删除</span>}>
        <button>删除</button>
      </Can>,
    );
    expect(screen.queryByText('删除')).toBeNull();
    expect(screen.getByText('不可删除')).toBeTruthy();
  });

  it('checks feature-level whitelist override', () => {
    useAuthStore.setState({
      features: {
        export: { allowed: true, matched_layer: 'user_allow', reason: 'ok', checked_entries: [] },
      },
    });
    render(
      <Can feature="export">
        <button>批量导出</button>
      </Can>,
    );
    expect(screen.getByText('批量导出')).toBeTruthy();
  });
});
