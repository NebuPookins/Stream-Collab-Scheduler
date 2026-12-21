import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useNavigate, NavigateFunction } from 'react-router-dom';
import { vi } from 'vitest';
import { Store } from '../src/types';
import GameDetailView from '../src/components/GameDetailView';
import PartnerDetailView from '../src/components/PartnerDetailView';
import { saveStore } from '../src/storage';

vi.mock('../src/storage', () => ({ saveStore: vi.fn(() => Promise.resolve()) }));

// Lets React know this environment supports act().
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store: Store = {
  games: [
    { id: 'g1', name: 'Existing Game', desiredPartners: 1, asks: [] },
    { id: 'g2', name: 'Other Game', desiredPartners: 1, asks: [] },
  ],
  partners: [{ id: 'p1', name: 'Existing Partner' }],
  settings: {
    greyThresholdDays: 3,
    unansweredAskExpiryDays: 10,
    deadlineWarningDays: 30,
    dateFormat: 'YYYY-MM-DD',
  },
};

type OnNavigate = (navigate: NavigateFunction) => void;

const NavigateCapture: React.FC<{ onNavigate: OnNavigate }> = ({ onNavigate }) => {
  const navigate = useNavigate();
  React.useEffect(() => onNavigate(navigate), [navigate, onNavigate]);
  return null;
};

const Harness: React.FC<{ initialPath: string; onNavigate: OnNavigate }> = ({ initialPath, onNavigate }) => {
  const [current, setStore] = React.useState<Store | null>(store);
  return (
    <MemoryRouter initialEntries={[initialPath]}>
      <NavigateCapture onNavigate={onNavigate} />
      <Routes>
        <Route path="/games/:id" element={<GameDetailView store={current!} setStore={setStore} />} />
        <Route path="/partners/:id" element={<PartnerDetailView store={current!} setStore={setStore} />} />
      </Routes>
    </MemoryRouter>
  );
};

describe.each([
  ['game', '/games', 'g1', 'Existing Game'],
  ['partner', '/partners', 'p1', 'Existing Partner'],
])('%s detail view', (_kind, base, existingId, existingName) => {
  let container: HTMLDivElement;
  let root: Root;
  let navigate: NavigateFunction;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const renderAt = (path: string) =>
    act(() => root.render(<Harness initialPath={path} onNavigate={n => { navigate = n; }} />));

  const nameInputValue = () =>
    Array.from(container.querySelectorAll('input')).some(input => input.value === existingName);

  it('shows the entity after navigating from a missing id to an existing one', () => {
    renderAt(`${base}/missing`);
    expect(container.textContent).toContain('Not found');

    act(() => navigate(`${base}/${existingId}`));
    expect(nameInputValue()).toBe(true);
  });

  it('shows "Not found" after navigating from an existing id to a missing one', () => {
    renderAt(`${base}/${existingId}`);
    expect(nameInputValue()).toBe(true);

    act(() => navigate(`${base}/missing`));
    expect(container.textContent).toContain('Not found');
  });
});

describe('game detail view transient state', () => {
  beforeEach(() => {
    vi.mocked(saveStore).mockClear();
  });

  it('does not carry an open Ask dialog over to another game', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let navigate: NavigateFunction | undefined;
    act(() => root.render(<Harness initialPath="/games/g1" onNavigate={n => { navigate = n; }} />));

    const askButton = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Ask');
    act(() => askButton!.click());
    expect(container.textContent).toContain('Request template');

    act(() => navigate!('/games/g2'));
    expect(container.textContent).not.toContain('Request template');

    act(() => root.unmount());
    container.remove();
  });

  it('leaves persistence to the App-level store effect', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<Harness initialPath="/games/g1" onNavigate={() => {}} />));

    const askButton = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Ask');
    act(() => askButton!.click());

    expect(saveStore).not.toHaveBeenCalled();

    act(() => root.unmount());
    container.remove();
  });
});
