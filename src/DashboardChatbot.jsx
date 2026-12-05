import { Fragment, useEffect, useRef, useState } from 'react';
import { Bot, MessageCircle, RotateCcw, Send, Sparkles, X } from 'lucide-react';

const SUGGESTIONS = [
  'What is my profit this month?',
  'Compare this month with last month',
  'Top 5 products this month',
  'Sales by marketplace last month',
  'Which products are low on stock?',
  'How do I make a GST bill?',
];
const WELCOME = { role: 'assistant', text: 'Hi! Ask me anything about your sales, profit, stock, invoices, customers or refills — for any product, marketplace or period. I can also explain how to use the app.' };

// Light formatting for answers: **bold**, and lines starting with •, -, * or "1." as list items.
function Formatted({ text }) {
  const inline = (line) => line.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
  const blocks = [];
  String(text || '').split('\n').forEach((raw) => {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*(?:[•*-]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      const last = blocks.at(-1);
      if (last?.type === 'list') last.items.push(bullet[1]); else blocks.push({ type: 'list', items: [bullet[1]] });
    } else if (line.trim()) blocks.push({ type: 'p', text: line.replace(/^#+\s*/, '') });
  });
  return <div className="chat-text">{blocks.map((block, i) => (block.type === 'list'
    ? <ul key={i}>{block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}</ul>
    : <p key={i}>{inline(block.text)}</p>))}</div>;
}

export default function DashboardChatbot({ month, chatMode = 'local' }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [messages, setMessages] = useState([WELCOME]);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, open, waiting]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  const ask = async (question = draft) => {
    const text = question.trim();
    if (!text || waiting) return;
    // The welcome message is UI only, so it is not sent as history.
    const history = messages.filter((m) => m !== WELCOME && !m.error).slice(-10).map(({ role, text: content }) => ({ role, text: content }));
    setMessages((current) => [...current, { role: 'user', text }]);
    setDraft('');
    setWaiting(true);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text, history, month }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || 'The assistant could not answer right now.');
      setMessages((current) => [...current, { role: 'assistant', text: result.answer, note: result.note }]);
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', error: true, text: `${error.message} Check that the app is connected, then try again.` }]);
    } finally {
      setWaiting(false);
      inputRef.current?.focus();
    }
  };

  return <div className="dashboard-chatbot">
    {open && <section className="chat-panel" role="dialog" aria-modal="false" aria-labelledby="chat-title">
      <header className="chat-header"><div className="chat-bot-avatar"><Bot size={18} /></div><div className="chat-header-copy"><strong id="chat-title">{chatMode === 'ai' ? 'AI business assistant' : 'Business assistant'}</strong><span><i />Answers from your live workspace data</span></div>
        {messages.length > 1 && <button className="chat-close" onClick={() => setMessages([WELCOME])} aria-label="Start a new conversation" title="New conversation"><RotateCcw size={15} /></button>}
        <button className="chat-close" onClick={() => setOpen(false)} aria-label="Close chat"><X size={17} /></button></header>
      <div className="chat-messages" aria-live="polite">
        {messages.map((message, index) => <div className={`chat-message ${message.role}${message.error ? ' chat-error' : ''}`} key={index}>
          <div className="chat-message-icon">{message.role === 'assistant' ? <Sparkles size={13} /> : 'You'}</div>
          <div className="chat-bubble">{message.role === 'assistant' ? <Formatted text={message.text} /> : <p>{message.text}</p>}{message.note && <small className="chat-note">{message.note}</small>}</div>
        </div>)}
        {waiting && <div className="chat-message assistant"><div className="chat-message-icon"><Sparkles size={13} /></div><div className="chat-bubble"><p className="chat-thinking">Checking your data…</p></div></div>}
        {messages.length === 1 && !waiting && <div className="chat-suggestions">{SUGGESTIONS.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}</div>}
        <div ref={endRef} />
      </div>
      <form className="chat-form" onSubmit={(event) => { event.preventDefault(); ask(); }}><input ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="e.g. Meesho profit in October" aria-label="Ask a question" disabled={waiting} /><button disabled={!draft.trim() || waiting} aria-label="Send message"><Send size={16} /></button></form>
      <div className="chat-footnote">{chatMode === 'ai' ? 'Figures are calculated from your workspace; a summary of the data you ask about is sent to the AI service. Please double-check important numbers.' : 'Answers are calculated from your workspace data.'}</div>
    </section>}
    <button className={`chat-launcher ${open ? 'open' : ''}`} onClick={() => setOpen((value) => !value)} aria-label={open ? 'Close assistant' : 'Open assistant'}>{open ? <X size={21} /> : <MessageCircle size={21} />}<span>{open ? 'Close' : 'Ask assistant'}</span></button>
  </div>;
}
