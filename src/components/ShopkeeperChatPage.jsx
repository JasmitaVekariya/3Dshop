import React, { useEffect, useRef, useState } from 'react';
import { Bot, Mic, MicOff, Send, Volume2, VolumeX } from 'lucide-react';
import RobotAvatar3D from './RobotAvatar3D.jsx';

const QUICK_PROMPTS = [
  'Hello! What do you sell here?',
  'How much is cooking oil?',
  'Where are cold drinks kept?',
  'Do you accept UPI payment?',
  'Any combo offers today?',
];

export default function ShopkeeperChatPage({ shopName, chatProviders }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: `Namaste! Welcome to ${shopName}. I am your AI shopkeeper robot — ask me anything by voice or text!`,
      engine: 'ready',
    },
  ]);
  const [input, setInput] = useState('');
  const [robotState, setRobotState] = useState('idle'); // idle | listening | thinking | speaking
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [speechLang, setSpeechLang] = useState('en-US');
  const [sttSupported, setSttSupported] = useState(false);
  const [error, setError] = useState('');

  const recognitionRef = useRef(null);
  const latestTranscriptRef = useRef('');
  const sentCurrentTurnRef = useRef(false);
  const chatEndRef = useRef(null);

  useEffect(() => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    setSttSupported(Boolean(SpeechRec));
    return () => {
      window.speechSynthesis?.cancel();
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const speakText = (text) => {
    if (!voiceEnabled || !('speechSynthesis' in window)) {
      setRobotState('idle');
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.pitch = 1.05;
    utterance.onstart = () => setRobotState('speaking');
    utterance.onend = () => setRobotState('idle');
    utterance.onerror = () => setRobotState('idle');
    window.speechSynthesis.speak(utterance);
  };

  const sendMessage = async (textToSend) => {
    const trimmed = (textToSend ?? input).trim();
    if (!trimmed) return;

    setError('');
    setInput('');
    const nextMessages = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setRobotState('thinking');

    try {
      const res = await fetch('/api/robot-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopName,
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chat request failed');

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: data.reply, engine: data.engine },
      ]);
      speakText(data.reply);
    } catch (err) {
      setRobotState('idle');
      setError(err.message || 'Could not reach shopkeeper API');
    }
  };

  const toggleListening = async () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Speech-to-Text is not supported in this browser. Please use Chrome or Edge.');
      return;
    }

    if (robotState === 'listening') {
      recognitionRef.current?.stop();
      setRobotState('idle');
      return;
    }

    window.speechSynthesis?.cancel();
    setError('');
    latestTranscriptRef.current = '';
    sentCurrentTurnRef.current = false;

    // Request microphone permission upfront so Chrome prompts & detects hardware issues clearly
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch (permErr) {
        setError(
          permErr.name === 'NotAllowedError'
            ? 'Microphone permission denied. Click the lock/site icon in the address bar and allow Microphone.'
            : `Microphone unavailable: ${permErr.message || permErr.name}`
        );
        return;
      }
    }

    const rec = new SpeechRec();
    rec.lang = speechLang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => setRobotState('listening');
    rec.onresult = (event) => {
      let transcript = '';
      let isFinal = false;
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
        if (event.results[i].isFinal) isFinal = true;
      }
      latestTranscriptRef.current = transcript;
      setInput(transcript);
      if (isFinal && transcript.trim() && !sentCurrentTurnRef.current) {
        sentCurrentTurnRef.current = true;
        rec.stop();
        sendMessage(transcript);
      }
    };
    rec.onerror = (e) => {
      setRobotState('idle');
      if (e.error === 'no-speech') {
        setError('No speech detected. Please speak into your microphone and try again.');
      } else if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Microphone permission blocked. Allow microphone access in your browser settings.');
      } else if (e.error === 'network') {
        setError('Browser Speech-to-Text network error. Check your internet connection or use Chrome/Edge.');
      } else if (e.error !== 'aborted') {
        setError(`Voice input error: ${e.error}`);
      }
    };
    rec.onend = () => {
      const pending = latestTranscriptRef.current.trim();
      if (pending && !sentCurrentTurnRef.current) {
        sentCurrentTurnRef.current = true;
        sendMessage(pending);
      } else {
        setRobotState((prev) => (prev === 'listening' ? 'idle' : prev));
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch (startErr) {
      setRobotState('idle');
      setError(`Could not start microphone: ${startErr.message}`);
    }
  };

  const activeEngineLabel = chatProviders?.groq
    ? 'Groq Llama 3.1 (Free Tier)'
    : chatProviders?.gemini
      ? 'Google Gemini Flash (Free Tier)'
      : 'Built-in Local Shopkeeper AI (Free · No Key)';

  return (
    <div className="robot-page">
      <div className="robot-stage">
        <div className="robot-stage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Bot size={20} color="#22d3ee" />
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                {shopName} · AI Shopkeeper Robot
              </div>
              <div style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                Engine: {activeEngineLabel}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select
              className="pill-btn"
              value={speechLang}
              onChange={(e) => setSpeechLang(e.target.value)}
              title="Voice recognition language"
            >
              <option value="en-US">Mic: EN-US</option>
              <option value="en-IN">Mic: EN-IN</option>
              <option value="hi-IN">Mic: HI-IN</option>
            </select>
            <span className={`state-pill state-${robotState}`}>
              {robotState === 'listening'
                ? 'Listening...'
                : robotState === 'speaking'
                  ? 'Speaking...'
                  : robotState === 'thinking'
                    ? 'Thinking...'
                    : 'Ready'}
            </span>
            <button
              type="button"
              className={`pill-btn ${voiceEnabled ? 'active' : ''}`}
              onClick={() => {
                if (voiceEnabled) window.speechSynthesis?.cancel();
                setVoiceEnabled((v) => !v);
              }}
              title="Toggle Text-to-Speech"
            >
              {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              {voiceEnabled ? 'Voice On' : 'Muted'}
            </button>
          </div>
        </div>

        <div className="robot-canvas-wrap">
          <RobotAvatar3D state={robotState} />
        </div>

        <div className="quick-prompts">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              className="pill-btn"
              onClick={() => sendMessage(q)}
              disabled={robotState === 'thinking'}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div className="chat-panel">
        <div className="chat-header">
          <strong>Customer ↔ Shopkeeper Conversation</strong>
          <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
            Web Speech STT &amp; TTS
          </span>
        </div>

        <div className="chat-messages">
          {messages.map((m, idx) => (
            <div key={idx} className={`chat-bubble ${m.role}`}>
              <div className="chat-role">
                {m.role === 'user' ? 'Customer (You)' : 'Shopkeeper Robot'}
              </div>
              <div>{m.content}</div>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>

        {error && (
          <div className="status-box" style={{ margin: '0 14px 10px', borderColor: '#ef4444', color: '#fca5a5' }}>
            {error}
          </div>
        )}

        <form
          className="chat-input-bar"
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
        >
          <button
            type="button"
            className={`mic-btn ${robotState === 'listening' ? 'active' : ''}`}
            onClick={toggleListening}
            disabled={!sttSupported || robotState === 'thinking'}
            title={sttSupported ? 'Speak to Shopkeeper (STT)' : 'Use Chrome/Edge for voice input'}
          >
            {robotState === 'listening' ? <MicOff size={18} /> : <Mic size={18} />}
          </button>

          <input
            className="input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              robotState === 'listening'
                ? 'Listening to your voice...'
                : 'Ask the shopkeeper by voice or type here...'
            }
          />

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: 'auto', padding: '10px 16px' }}
            disabled={!input.trim() || robotState === 'thinking'}
          >
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}
