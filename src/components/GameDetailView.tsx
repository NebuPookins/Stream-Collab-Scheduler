import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import { formatDistanceToNow, set, startOfMinute } from 'date-fns';
import { v4 as uuidv4 } from 'uuid';
import { Store, AskRecord, Partner } from '../types';
import { saveStore } from '../storage';
import { formatDate, formatDateTime, formatTimeOfDay, formatWeekday, getDatePickerFormat } from '../helpers/dateFormatter';
import { getAllUniqueTags } from '../helpers/tagUtils';
import { sortPartners } from '../helpers/partnerSorters';
import { getSteamAppIdFromUrl, getSteamCoverUrl, getPartnerGameStates, isStale } from '../helpers/storeUtils';
import { isPartnerAvailable } from '../helpers/scheduleParser';
import { candidateTimes, shouldShowAvailability, getAnswer, setAnswer, retimeAnswers, tallyTimes, isCommitted, hasReplied } from '../helpers/availability';
import MarkdownNotesField from './MarkdownNotesField';
import AvailabilityToggle from './AvailabilityToggle';

const DATEPICKER_PORTAL_ID = 'datepicker-portal';

interface GameDetailProps { store: Store; setStore: React.Dispatch<React.SetStateAction<Store | null>>; }
interface GameEditorProps extends GameDetailProps { gameIndex: number; }

interface PartnerWithAvailability extends Partner {
  availableForScheduledTimes: boolean;
}
// AskDialog component for the Ask modal
const AskDialog: React.FC<{ message: string; onClose: () => void }> = ({ message, onClose }) => {
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => {
    if (textareaRef.current) textareaRef.current.select();
  }, []);
  const handleCopyAndClose = async () => {
    if (textareaRef.current) {
      try {
        await navigator.clipboard.writeText(textareaRef.current.value);
      } catch (err) {
        // Fallback for older browsers or when clipboard API is not available
        textareaRef.current.select();
        document.execCommand('copy');
      }
    }
    onClose();
  };
  return (
    <div
      style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.3)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={onClose}
    >
      <div
        style={{ background: 'white', borderRadius: 8, padding: 24, width: '50vw', boxShadow: '0 2px 16px rgba(0,0,0,0.2)' }}
        onClick={e => e.stopPropagation()}
      >
        <h5>Request template</h5>
        <textarea ref={textareaRef} className="form-control mb-3" rows={10} defaultValue={message} readOnly />
        <div className="d-flex justify-content-end">
          <button className="btn btn-primary" onClick={handleCopyAndClose}>Copy to clipboard and close</button>
        </div>
      </div>
    </div>
  );
};

// Looks up the game before rendering the editor, so the editor's hooks always
// run unconditionally: moving between a missing and an existing game on this
// route (e.g. via browser history) must not change how many hooks a component calls.
// Keying the editor by id also gives each game fresh transient UI state (half-typed
// inputs, open dialogs); the editor's sync effect still handles store changes to the same game.
const GameDetailView: React.FC<GameDetailProps> = ({ store, setStore }) => {
  const { id } = useParams();
  const gameIndex = store.games.findIndex(g => g.id === id);
  if (gameIndex < 0) return <div>Not found</div>;
  return <GameDetailEditor key={id} store={store} setStore={setStore} gameIndex={gameIndex} />;
};

const GameDetailEditor: React.FC<GameEditorProps> = ({ store, setStore, gameIndex }) => {
  const navigate = useNavigate();
  const game = store.games[gameIndex];
  
  const [name, setName] = useState(game.name);
  const [deadline, setDeadline] = useState<Date | undefined>(game.deadline);
  const [desiredPartners, setDesiredPartners] = useState(game.desiredPartners);
  const [storeUrlInput, setStoreUrlInput] = useState(game.storeUrl || '');
  const [coverUrl, setCoverUrl] = useState(game.manualMetadata?.coverUrl);
  const [steamCoverPlaceholder, setSteamCoverPlaceholder] = useState<string | undefined>(undefined);
  const [tags, setTags] = useState<string[]>(game.tags || []);
  const [newTagInput, setNewTagInput] = useState('');
  const [notes, setNotes] = useState(game.notes || '');
  const [doneState, setDoneState] = useState(game.done);
  const [scheduledTimes, setScheduledTimes] = useState<Date[]>(game.scheduledTimes || []);
  const [askDialog, setAskDialog] = useState<{ open: boolean; partnerId?: string } | null>(null);

  const allStoreTags = React.useMemo(() => getAllUniqueTags(store), [store]);

  // This effect handles the auto-population of the Steam cover placeholder when a valid Steam URL is entered
  React.useEffect(() => {
    const steamAppId = getSteamAppIdFromUrl(storeUrlInput);
    setSteamCoverPlaceholder(getSteamCoverUrl(steamAppId));
  }, [storeUrlInput]); // Dependency only on storeUrlInput

  // Local state for game asks, to allow editing
  const [asks, setAsks] = useState<AskRecord[]>(game.asks);

  const initialLoadComplete = useRef(false);

  // Effect to reset initialLoadComplete flag when the game prop itself changes
  useEffect(() => {
    initialLoadComplete.current = false;
    setName(game.name);
    setDeadline(game.deadline);
    setDesiredPartners(game.desiredPartners);
    setStoreUrlInput(game.storeUrl || '');
    setCoverUrl(game.manualMetadata?.coverUrl);
    setAsks(game.asks);
    setTags(game.tags || []);
    setNotes(game.notes || '');
    setDoneState(game.done);
    setScheduledTimes(game.scheduledTimes || []);
  }, [game]);

  // useEffect for saving
  useEffect(() => {
    if (!initialLoadComplete.current) {
      // Check if all state variables have been initialized based on 'game' prop
      // This is a bit of a heuristic, but tries to wait until the first sync from 'game' is done.
      if (name === game.name && deadline === game.deadline && desiredPartners === game.desiredPartners &&
          storeUrlInput === (game.storeUrl || '') && coverUrl === game.manualMetadata?.coverUrl &&
          JSON.stringify(asks) === JSON.stringify(game.asks) && JSON.stringify(tags) === JSON.stringify(game.tags || []) &&
          notes === (game.notes || '') && JSON.stringify(doneState) === JSON.stringify(game.done) &&
          JSON.stringify(scheduledTimes) === JSON.stringify(game.scheduledTimes || [])) {
        initialLoadComplete.current = true;
      }
      return; // Don't save on initial load or during the state sync from game prop
    }

    const updatedManualMetadata = { ...(game.manualMetadata || {}), coverUrl };

    const updatedGame = {
      ...game,
      name,
      deadline,
      desiredPartners,
      storeUrl: storeUrlInput,
      manualMetadata: updatedManualMetadata,
      asks,
      tags,
      notes,
      done: doneState,
      scheduledTimes,
    };

    const newGames = [...store.games];
    newGames[gameIndex] = updatedGame;
    const newStore = { ...store, games: newGames };
    setStore(newStore); // Update local React state first
    saveStore(newStore); // Then persist to storage
  }, [name, deadline, desiredPartners, storeUrlInput, coverUrl, asks, tags, notes, doneState, scheduledTimes, game, gameIndex, store, setStore]);


  const askedIds = asks.map(a => a.partnerId);
  const now = new Date();
  const greyThreshold = store.settings.greyThresholdDays;

  const partnersForConsideration = store.partners
    .filter(p => !askedIds.includes(p.id))
    .filter(p => !deadline || !p.busyUntil || new Date(p.busyUntil) <= deadline)
    .map((p): PartnerWithAvailability => {
      // Check if partner is available for any of the game's scheduled times
      let availableForScheduledTimes = true;
      if (scheduledTimes.length > 0) {
        availableForScheduledTimes = scheduledTimes.some(scheduledTime => 
          isPartnerAvailable(p.schedule || '', scheduledTime)
        );
      }
      
      return { ...p, availableForScheduledTimes };
    });

  const availablePartners = sortPartners(partnersForConsideration, store.games, store.settings.unansweredAskExpiryDays, tags);

  const busyPartners = store.partners
    .filter(p => !askedIds.includes(p.id) && deadline && p.busyUntil && new Date(p.busyUntil) > deadline);

  const askPartner = (pid: string) => {
    const newAsk: AskRecord = { partnerId: pid, askedOn: new Date(), confirmed: null, response: '' };
    const updatedAsks = [...asks, newAsk];
    setAsks(updatedAsks);
    // No direct setStore here, will be handled by useAutosave or immediateSave via memoizedSave
  };

  const handleAskChange = (index: number, field: keyof AskRecord, value: any) => {
    const updatedAsks = asks.map((ask, i) => {
      if (i === index) {
        return { ...ask, [field]: value };
      }
      return ask;
    });
    setAsks(updatedAsks);
  };

  const handleConfirmationChange = (index: number, value: boolean | null) => {
    const updatedAsks = asks.map((ask, i) => {
      if (i === index) {
        return { ...ask, confirmed: value };
      }
      return ask;
    });
    setAsks(updatedAsks);
  };

  const deleteAsk = (index: number) => {
    const updatedAsks = asks.filter((_, i) => i !== index);
    setAsks(updatedAsks);
  };

  const candidates = candidateTimes(scheduledTimes);
  const showDateColumns = shouldShowAvailability(candidates, asks);
  const tallies = tallyTimes(asks, candidates);

  const labelBoostrapColumns = 3;
  const fieldBootstrapColumns = 12 - labelBoostrapColumns;

  const addTag = () => {
    if (newTagInput && !tags.includes(newTagInput)) {
      setTags([...tags, newTagInput]);
      setNewTagInput('');
    }
  };

  const removeTag = (tagToRemove: string) => {
    setTags(tags.filter(tag => tag !== tagToRemove));
  };

  const handleMarkAsDone = () => {
    setDoneState({ date: new Date(), streamingNotes: '' });
  };

  const handleUnmarkAsDone = () => {
    setDoneState(undefined);
  };

  const handleScheduleAgain = () => {
    // Create a clone of the current game with reset fields
    const newGame = {
      id: uuidv4(),
      name: game.name,
      storeUrl: game.storeUrl,
      manualMetadata: game.manualMetadata,
      tags: game.tags,
      desiredPartners: game.desiredPartners,
      notes: game.notes,
      // Reset these fields
      deadline: undefined,
      scheduledTimes: [],
      asks: [],
      done: undefined,
      trashed: false
    };

    // Add the new game to the store
    const newStore = {
      ...store,
      games: [...store.games, newGame]
    };
    setStore(newStore);
    saveStore(newStore);

    // Navigate to the new game
    navigate(`/games/${newGame.id}`);
  };


  const removeScheduledTime = (dateToRemove: Date) => {
    setScheduledTimes(scheduledTimes.filter(time => time.getTime() !== dateToRemove.getTime()));
  };

  const updateScheduledTime = (oldDate: Date, pickedDate: Date) => {
    // Whole minutes only, so the time can match stored answers exactly.
    const newDate = startOfMinute(pickedDate);
    if (scheduledTimes.some(time => time.getTime() !== oldDate.getTime() && time.getTime() === newDate.getTime())) {
      console.warn('updateScheduledTime: new time is already scheduled; ignoring the edit', {
        gameId: game.id,
        oldTime: oldDate.toISOString(),
        newTime: newDate.toISOString(),
      });
      return;
    }
    setScheduledTimes(scheduledTimes.map(time => time.getTime() === oldDate.getTime() ? newDate : time));
    setAsks(retimeAnswers(asks, oldDate, newDate));
  };

  const handleAnswerChange = (partnerId: string, time: Date, answer: boolean | null) => {
    setAsks(asks.map(ask => ask.partnerId === partnerId ? setAnswer(ask, time, answer, candidates) : ask));
  };

  const pickTime = (time: Date) => {
    const ok = window.confirm(
      `Schedule only ${formatDateTime(time, store.settings.dateFormat)}? ` +
      `This removes the other scheduled times. Recorded answers are kept.`
    );
    if (ok) setScheduledTimes([time]);
  };

  const getDiscordTimestamp = (date: Date) => {
    const unixTimestamp = Math.floor(date.getTime() / 1000);
    return `<t:${unixTimestamp}:F>`;
  };

  // Helper to build the ask message
  const buildAskMessage = (partner: any) => {
    let msg = `Hi ${partner.name}! Would you like to collab ${name} with me? ${storeUrlInput}`;
    if (scheduledTimes.length === 1) {
      msg += `\n\nIt would be on ${getDiscordTimestamp(scheduledTimes[0])}.`;
    } else if (scheduledTimes.length > 1) {
      msg += `\n\nIt would be on one of the following dates:\n`;
      // Sort scheduledTimes before displaying
      const sortedTimes = [...scheduledTimes].sort((a, b) => a.getTime() - b.getTime());
      msg += sortedTimes.map(d => `- ${getDiscordTimestamp(d)}`).join('\n');
    }
    const lovedTags = (tags || []).filter(tag => partner.lovesTags?.includes(tag));
    const hatedTags = (tags || []).filter(tag => partner.hatesTags?.includes(tag));
    if (lovedTags.length > 0) {
      msg += `\n\nI think you might like the game because it contains: ${lovedTags.join(', ')}.`;
    }
    if (hatedTags.length > 0) {
      msg += `\n\nBut fair warning, this game contains: ${hatedTags.join(', ')}.`;
    }
    return msg;
  };

  const imageUrlForDisplay: string = coverUrl || steamCoverPlaceholder || "https://placehold.co/428x200?text=No+Game+Image";

  return (
    <div>
      {/* Ask Dialog Modal */}
      {askDialog && askDialog.open && askDialog.partnerId && (() => {
        const partner = store.partners.find(p => p.id === askDialog.partnerId);
        if (!partner) return null;
        const defaultMsg = buildAskMessage(partner);
        return <AskDialog message={defaultMsg} onClose={() => setAskDialog(null)} />;
      })()}
      {/* End Ask Dialog Modal */}
      {game.trashed && (
        <div className="alert alert-warning mb-4">
          <h4>This game is in the Trash</h4>
          <p>You can restore it using the button below, or permanently delete it from Settings.</p>
          <button className="btn btn-success" onClick={() => {
            setStore({
              ...store,
              games: store.games.map(g => g.id === game.id ? { ...g, trashed: false } : g)
            });
          }}>Restore from Trash</button>
        </div>
      )}
      
      {storeUrlInput ? (
        <a href={storeUrlInput} target="_blank" rel="noopener noreferrer">
          <img src={imageUrlForDisplay} alt="Game Cover" className="img-fluid mb-3" style={{ maxHeight: '200px' }}/>
        </a>
      ) : (
        <img src={imageUrlForDisplay} alt="Game Cover" className="img-fluid mb-3" style={{ maxHeight: '200px' }}/>
      )}
      <div className="d-flex justify-content-between align-items-center mb-3">
        <button className="btn btn-link" onClick={() => navigate(-1)}>Back</button>
        <div>
          {doneState ? (
            <>
              <button className="btn btn-warning me-2" onClick={handleUnmarkAsDone}>Unmark Done</button>
              <button className="btn btn-primary me-2" onClick={handleScheduleAgain}>Schedule Again</button>
            </>
          ) : (
            <button className="btn btn-success me-2" onClick={handleMarkAsDone}>Mark as Done</button>
          )}
          {!game.trashed && (
            <button className="btn btn-outline-danger" onClick={() => {
              setStore({
                ...store,
                games: store.games.map(g => g.id === game.id ? { ...g, trashed: true } : g)
              });
              navigate('/games');
            }}>Move to Trash</button>
          )}
        </div>
      </div>
      <div className="row mb-3">
        <input className="form-control form-control-lg" placeholder="Name" value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div className="row mb-3">
        <label className={`col-sm-${labelBoostrapColumns} col-form-label`}>Deadline</label>
        <div className={`col-sm-${fieldBootstrapColumns}`}>
          <DatePicker
            selected={deadline}
            onChange={(d) => setDeadline(d || undefined)}
            isClearable
            className="form-control"
            dateFormat={getDatePickerFormat(store.settings.dateFormat)}
          />
        </div>
      </div>
      <div className="row mb-3">
        <label className={`col-sm-${labelBoostrapColumns} col-form-label`}>Desired # Partners</label>
        <div className={`col-sm-${fieldBootstrapColumns}`}>
          <input type="number" className="form-control" value={desiredPartners} onChange={e=>setDesiredPartners(+e.target.value)} />
        </div>
      </div>
      <div className="row mb-3">
        <label className={`col-sm-${labelBoostrapColumns} col-form-label`}>Store Page URL</label>
        <div className={`col-sm-${fieldBootstrapColumns}`}>
          <input className="form-control" value={storeUrlInput} onChange={e => setStoreUrlInput(e.target.value)} />
          {name.trim() && (
            <a
              className="form-text d-inline-block"
              href={`https://store.steampowered.com/search?${new URLSearchParams({ term: name.trim() }).toString()}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Search Steam for "{name.trim()}"
            </a>
          )}
        </div>
      </div>
      <div className="row mb-3">
        <label className={`col-sm-${labelBoostrapColumns} col-form-label`}>Cover URL</label>
        <div className={`col-sm-${fieldBootstrapColumns}`}>
          <input
            className="form-control"
            value={coverUrl || ''}
            onChange={e => setCoverUrl(e.target.value)}
            placeholder={steamCoverPlaceholder || ''}
          />
        </div>
      </div>

      <MarkdownNotesField
        value={notes}
        onChange={setNotes}
        label="Notes"
        placeholder="Enter notes here..."
      />

      <div className="row mb-3">
        <label className={`col-sm-${labelBoostrapColumns} col-form-label`}>Tags</label>
        <div className={`col-sm-${fieldBootstrapColumns}`}>
          <div>
            {tags.map(tag => (
              <span key={tag} className="badge bg-secondary me-1">
                {tag}
                <button type="button" className="btn-close btn-close-white ms-1" aria-label="Remove tag" onClick={() => removeTag(tag)}></button>
              </span>
            ))}
          </div>
          <div className="input-group mt-2">
            <input
              type="text"
              className="form-control"
              value={newTagInput}
              onChange={e => setNewTagInput(e.target.value)}
              onKeyPress={e => { if (e.key === 'Enter') { addTag(); e.preventDefault(); } }}
              placeholder="Add new tag"
              list="all-tags-datalist"
            />
            <datalist id="all-tags-datalist">
              {allStoreTags.map(tag => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
            <button className="btn btn-outline-secondary" type="button" onClick={addTag}>Add</button>
          </div>
        </div>
      </div>

      <div className="row mb-3">
        <label className={`col-sm-${labelBoostrapColumns} col-form-label`}>Scheduled Times</label>
        <div className={`col-sm-${fieldBootstrapColumns}`}>
          {isStale({ ...game, scheduledTimes, done: doneState }, new Date()) && (
            <div className="alert alert-warning" role="alert">
              ⏰ All scheduled times for this game have passed. Click "Mark as Done" if it was streamed, or "Move to Trash" if it won't be.
            </div>
          )}
          {scheduledTimes.length === 0 ? (
            <></>
          ) : (
            <div>
              {/* Sort scheduledTimes before rendering */}
              {[...scheduledTimes].sort((a, b) => a.getTime() - b.getTime()).map((time, index) => (
                <div key={index} className="d-flex align-items-center mb-2">
                  <button 
                    className="btn btn-outline-danger btn-sm" 
                    onClick={() => removeScheduledTime(time)}
                    title="Remove scheduled time"
                  >
                    ×
                  </button>
                  &nbsp;
                  <div style={{ width: 'auto' }}>
                    <DatePicker
                      selected={time}
                      onChange={(date) => updateScheduledTime(time, date || new Date())}
                      showTimeSelect
                      timeFormat="HH:mm"
                      timeIntervals={60}
                      dateFormat={getDatePickerFormat(store.settings.dateFormat) + ' h:mm aa'}
                      className="form-control me-2"
                    />
                  </div>
                  &nbsp;
                  <span className="me-2" style={{ fontSize: '0.95em', minWidth: '2.5em', textAlign: 'center' }}>
                    {formatWeekday(time).toUpperCase()}
                  </span>
                  <code className="me-2" style={{ fontSize: '0.9em' }}>
                    {getDiscordTimestamp(time)}
                  </code>
                  {/* Show warning if scheduled time is on or after the deadline date */}
                  {deadline && (() => {
                    const deadlineDate = new Date(deadline.getFullYear(), deadline.getMonth(), deadline.getDate());
                    const timeDate = new Date(time.getFullYear(), time.getMonth(), time.getDate());
                    return timeDate.getTime() >= deadlineDate.getTime();
                  })() && (
                    <span title="Scheduled time is on or after deadline" style={{ fontSize: '1.2em' }}>⚠️</span>
                  )}
                </div>
              ))}
            </div>
          )}
          {/* Always show an empty DatePicker for adding a new scheduled time */}
          <div className="d-flex align-items-center mb-2">
            <div style={{ width: 'auto' }}>
              <DatePicker
                selected={null}
                onChange={(date) => {
                  if (date) {
                    // If the user picked a date (not a time), and the time is 00:00, set to defaultScheduledHour/minute
                    const hour = store.settings.defaultScheduledHour ?? 18;
                    const minute = store.settings.defaultScheduledMinute ?? 0;
                    const picked = startOfMinute(date);
                    const d = picked.getHours() === 0 && picked.getMinutes() === 0
                      ? set(picked, { hours: hour, minutes: minute })
                      : picked;
                    if (scheduledTimes.some(time => time.getTime() === d.getTime())) {
                      console.warn('Add scheduled time: time is already scheduled; ignoring it', { time: d, scheduledTimes });
                    } else {
                      setScheduledTimes([...scheduledTimes, d]);
                    }
                  }
                }}
                showTimeSelect
                timeFormat="HH:mm"
                timeIntervals={60}
                dateFormat={getDatePickerFormat(store.settings.dateFormat) + ' h:mm aa'}
                className="form-control me-2"
                placeholderText="Add a scheduled time..."
              />
            </div>
          </div>
        </div>
      </div>

      {doneState && doneState.date ? (
        <div>
          <h3>
            Streamed with (
            <DatePicker
              selected={new Date(doneState.date)}
              onChange={date => {
                if (date) setDoneState({ ...doneState, date });
              }}
              className="form-control d-inline-block"
              dateFormat={getDatePickerFormat(store.settings.dateFormat)}
            />
            )
          </h3>
          <ul className="list-group mb-3">
            {asks.filter(a => isCommitted(a, scheduledTimes)).map(a => {
              const partner = store.partners.find(p => p.id === a.partnerId);
              return (
                <li key={a.partnerId} className="list-group-item">
                  {partner ? <Link to={`/partners/${partner.id}`}>{partner.name}</Link> : 'Unknown Partner'}
                </li>
              );
            })}
          </ul>
          <MarkdownNotesField
            value={doneState.streamingNotes}
            onChange={(value) => setDoneState({ ...doneState, streamingNotes: value })}
            label="Streaming Notes"
            placeholder="Enter stream notes here (markdown)..."
          />
        </div>
      ) : (
        <>
          <h3>Asked</h3>
          <div id={DATEPICKER_PORTAL_ID} />
          <div className="table-responsive">
          <table className="table">
            <thead>
              <tr>
                <th>Partner</th>
                <th style={{ minWidth: '10rem' }}>Asked on</th>
                <th>Response</th>
                {showDateColumns ? tallies.map(({ time, isBest }) => (
                  <th key={time.getTime()} className={`text-nowrap ${isBest ? 'table-warning' : ''}`}>
                    <div>{formatWeekday(time)}</div>
                    <div>{formatDate(time, store.settings.dateFormat)}</div>
                    <div className="fw-normal">{formatTimeOfDay(time)}</div>
                  </th>
                )) : <th>Status</th>}
                <th>Delete</th>
              </tr>
            </thead>
            <tbody>
            {asks.sort((a,b) => new Date(a.askedOn).getTime() - new Date(b.askedOn).getTime()).map((a, index) => {
              const partner = store.partners.find(p=>p.id===a.partnerId);
              const partnerName = partner?.name ?? 'Unknown Partner';
              // Ensure askedOn is a Date object for DatePicker
              const askedOnDate = typeof a.askedOn === 'string' ? new Date(a.askedOn) : a.askedOn;
              const didntAnswer = !hasReplied(a, scheduledTimes) && ((now.getTime() - askedOnDate.getTime())/(1000*60*60*24) > greyThreshold);
              const confirmedNo = a.confirmed === false;
              const confirmedYes = a.confirmed === true;

              // Determine row highlighting based on confirmation status
              let rowClassName = '';
              if (confirmedNo) {
                rowClassName = 'table-danger'; // Red for confirmed "no"
              } else if (confirmedYes) {
                rowClassName = 'table-success'; // Green for confirmed "yes"
              } else if (didntAnswer) {
                rowClassName = 'table-danger'; // Red for unanswered (existing behavior)
              }

              const tagFeedback = partner && tags.length > 0 ? (
                <>
                  {tags.map(tag => {
                    if (partner.lovesTags?.includes(tag)) {
                      return <span key={`${partner.id}-loves-${tag}`} title={`Loves: ${tag}`}>❤️</span>;
                    }
                    if (partner.hatesTags?.includes(tag)) {
                      return <span key={`${partner.id}-hates-${tag}`} title={`Hates: ${tag}`}>🗑️</span>;
                    }
                    return null;
                  })}
                </>
              ) : null;

              const confirmationBoxes = (
                <div className="d-flex gap-2">
                  <div className="form-check">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id={`thumbs-up-${index}`}
                      checked={a.confirmed === true}
                      onChange={(e) => handleConfirmationChange(index, e.target.checked ? true : null)}
                      title="Partner confirmed yes"
                    />
                    <label className="form-check-label" htmlFor={`thumbs-up-${index}`}>
                      👍
                    </label>
                  </div>
                  <div className="form-check">
                    <input
                      type="checkbox"
                      className="form-check-input"
                      id={`thumbs-down-${index}`}
                      checked={a.confirmed === false}
                      onChange={(e) => handleConfirmationChange(index, e.target.checked ? false : null)}
                      title="Partner responded no"
                    />
                    <label className="form-check-label" htmlFor={`thumbs-down-${index}`}>
                      👎
                    </label>
                  </div>
                </div>
              );

              return (
                <tr key={a.partnerId + index} className={rowClassName}>
                  <th scope="row">
                    {partner ? <Link to={`/partners/${partner.id}`}>{partnerName}</Link> : partnerName}
                    {tagFeedback && <span className="ms-2">{tagFeedback}</span>}
                    {confirmedYes && !isCommitted(a, scheduledTimes) && (
                      <small className="ms-2 text-muted fw-normal">can't make the picked date</small>
                    )}
                  </th>
                  <td>
                    <DatePicker
                      selected={askedOnDate}
                      onChange={(date) => handleAskChange(index, 'askedOn', date || new Date())}
                      className="form-control form-control-sm d-inline-block"
                      dateFormat={getDatePickerFormat(store.settings.dateFormat)}
                      portalId={DATEPICKER_PORTAL_ID}
                    />
                    {askedOnDate instanceof Date && !isNaN(askedOnDate.getTime()) ? (
                      <small className="ms-2 text-muted">
                        {formatDistanceToNow(askedOnDate, { addSuffix: true })}
                      </small>
                    ) : null}
                    </td>
                    <td>
                    <div className="d-flex align-items-center gap-2">
                      <input
                        type="text"
                        className="form-control form-control-sm d-inline-block"
                        style={{ width: 'auto', minWidth: '200px' }}
                        value={a.response || ''}
                        onChange={(e) => handleAskChange(index, 'response', e.target.value)}
                      />
                      {showDateColumns && confirmationBoxes}
                    </div>
                  </td>
                  {showDateColumns ? (
                    tallies.map(({ time }) => {
                      const answer = getAnswer(a, time);
                      return (
                        <td key={time.getTime()} className="text-nowrap">
                          {confirmedNo ? (
                            <span className="opacity-50">–</span>
                          ) : (
                            <>
                              <AvailabilityToggle
                                answer={answer}
                                label={`${partnerName}, ${formatDateTime(time, store.settings.dateFormat)}`}
                                onChange={(newAnswer) => handleAnswerChange(a.partnerId, time, newAnswer)}
                              />
                              {answer === null && partner && !isPartnerAvailable(partner.schedule || '', time) && (
                                <span className="ms-1" title={partner.schedule || ''}>⚠️</span>
                              )}
                            </>
                          )}
                        </td>
                      );
                    })
                  ) : (
                    <td>{confirmationBoxes}</td>
                  )}
                  <td>
                    <button className="btn btn-sm btn-danger" onClick={() => { deleteAsk(index); }}>Delete</button>
                  </td>
                </tr>
              );
            })}
            </tbody>
            {showDateColumns && (
              <tfoot>
                <tr>
                  <th colSpan={3} scope="row">Can make it</th>
                  {tallies.map(({ time, canMake, isBest }) => (
                    <td key={time.getTime()} className={isBest ? 'table-warning fw-bold' : ''}>
                      {canMake}{isBest && <span title="Best date" aria-label="Best date"> ★</span>}
                    </td>
                  ))}
                  <td />
                </tr>
                <tr>
                  <th colSpan={3} scope="row">No answer yet</th>
                  {tallies.map(({ time, noAnswer, isBest }) => (
                    <td key={time.getTime()} className={isBest ? 'table-warning' : ''}>{noAnswer}</td>
                  ))}
                  <td />
                </tr>
                {candidates.length >= 2 && (
                  <tr>
                    <th colSpan={3} scope="row" />
                    {tallies.map(({ time }) => (
                      <td key={time.getTime()}>
                        <button
                          className="btn btn-sm btn-outline-primary"
                          onClick={() => pickTime(time)}
                          aria-label={`Pick ${formatDateTime(time, store.settings.dateFormat)}`}
                        >
                          Pick
                        </button>
                      </td>
                    ))}
                    <td />
                  </tr>
                )}
              </tfoot>
            )}
          </table>
          </div>

          <h3>Available</h3>
          <ul className="list-group mb-3">
            {availablePartners.map(p => {
              const tagFeedback = tags.length > 0 ? (
                <>
                  {tags.map(tag => {
                    if (p.lovesTags?.includes(tag)) {
                      return <span key={`${p.id}-loves-${tag}`} title={`Loves: ${tag}`}>❤️</span>;
                    }
                    if (p.hatesTags?.includes(tag)) {
                      return <span key={`${p.id}-hates-${tag}`} title={`Hates: ${tag}`}>👎🏻</span>;
                    }
                    return null;
                  })}
                </>
              ) : null;

              return (
              <li key={p.id} className={`list-group-item d-flex justify-content-between ${!p.availableForScheduledTimes ? 'list-group-item-warning' : ''}`}>
                <div>
                  <Link to={`/partners/${p.id}`}>{p.name}</Link>
                  {p.busyUntil && new Date(p.busyUntil) > new Date() && (
                    <span className="ms-1 text-muted">
                      (busy until {formatDate(p.busyUntil, store.settings.dateFormat)})
                    </span>
                  )}
                  {!p.availableForScheduledTimes && scheduledTimes.length > 0 && (
                    <span
                      className="ms-1 badge bg-warning text-dark"
                      title={p.schedule || 'No schedule info'}
                    >
                      ⚠️ Schedule Conflict
                    </span>
                  )}
                  {tagFeedback && <span className="ms-2">{tagFeedback}</span>}
                </div>
                <div>
                {(() => {
                  const { plannedStreams, pendingAsks } = getPartnerGameStates(p, store.games, store.settings.unansweredAskExpiryDays, game.id);

                  const formatGameLinks = (games: { id: string, name: string }[]) => {
                    return games.map((g, index) => (
                      <React.Fragment key={g.id}>
                        <Link to={`/games/${g.id}`}>{g.name}</Link>
                        {index < games.length - 1 ? ', ' : ''}
                      </React.Fragment>
                    ));
                  };

                  if (plannedStreams.length > 0 || pendingAsks.length > 0) {
                    const confirmedLinks = plannedStreams.length > 0 ?
                      <>streaming [{formatGameLinks(plannedStreams.map(g => ({ id: g.id, name: g.name })))}]</> : null;
                    const unconfirmedLinks = pendingAsks.length > 0 ?
                      <>waiting for response for [{formatGameLinks(pendingAsks.map(g => ({ id: g.id, name: g.name })))}]</> : null;

                    return (
                      <small className="ms-2 text-muted d-block">
                        (Already {confirmedLinks}
                        {confirmedLinks && unconfirmedLinks ? ", " : ""}
                        {unconfirmedLinks})
                      </small>
                    );
                  }
                  return null;
                })()}
                </div>
                <button className="btn btn-sm btn-outline-primary ms-2" onClick={() => { askPartner(p.id); setAskDialog({ open: true, partnerId: p.id }); }}>Ask</button>
              </li>
              );
            })}
          </ul>

          <h3>Busy</h3>
          <ul className="list-group">
            {busyPartners.map(p => (
              <li key={p.id} className="list-group-item text-muted">
                <Link to={`/partners/${p.id}`} className="text-muted">{p.name}</Link> (busy until {p.busyUntil ? formatDate(p.busyUntil, store.settings.dateFormat) : ''})
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};
export default GameDetailView;