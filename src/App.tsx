import { useState, useEffect, useMemo, useRef } from 'react';
import { Play, Settings, Plus, Trash2, Zap, LayoutTemplate, Save, FolderOpen, FilePlus, ChevronDown } from 'lucide-react';
import './App.css';

// --- Types ---

interface TestCase {
  id: string;
  values: Record<string, string>;
}

interface TestResult {
  id: string;
  output: string;
  status: 'pending' | 'success' | 'error';
  latency: number;
}

interface Config {
  apiKey: string;
  systemPrompt: string;
  userPromptTemplate: string;
  testCases: TestCase[];
}

interface SavedPrompt extends Config {
  id: string;
  name: string;
  updatedAt: number;
}

interface LayoutState {
  sidebarWidth: number;
  systemPromptHeight: number;
  inputTableHeight: number;
}

// --- Constants ---

const DEFAULT_CONFIG: Config = {
  apiKey: '',
  systemPrompt: 'You are a helpful coding assistant. Be concise.',
  userPromptTemplate: 'Explain {{topic}} to a {{audience}} level student.\nKey constraint: {{constraint}}',
  testCases: [
    { id: '1', values: { topic: 'Recursion', audience: '5th grade', constraint: 'No code examples' } },
    { id: '2', values: { topic: 'Redux', audience: 'Senior Dev', constraint: 'Focus on middleware' } }
  ]
};

const DEFAULT_PROMPT: SavedPrompt = {
  ...DEFAULT_CONFIG,
  id: 'default-prompt',
  name: 'Default Project',
  updatedAt: Date.now(),
};

export default function App() {
  // --- State: Prompts & Storage ---
  
  const [savedPrompts, setSavedPrompts] = useState<SavedPrompt[]>(() => {
    const saved = localStorage.getItem('gemini_runner_prompts');
    return saved ? JSON.parse(saved) : [DEFAULT_PROMPT];
  });

  const [activePromptId, setActivePromptId] = useState<string>(() => {
    return localStorage.getItem('gemini_runner_active_id') || DEFAULT_PROMPT.id;
  });

  // The current working state (Config)
  const [config, setConfig] = useState<Config>(() => {
    // Try to restore the exact "work in progress" state first
    const wip = localStorage.getItem('gemini_runner_v5_config');
    if (wip) return JSON.parse(wip);
    
    // Fallback to the active prompt from the library
    const saved = localStorage.getItem('gemini_runner_prompts');
    const prompts = saved ? JSON.parse(saved) : [DEFAULT_PROMPT];
    const active = prompts.find((p: SavedPrompt) => p.id === (localStorage.getItem('gemini_runner_active_id') || DEFAULT_PROMPT.id));
    return active || DEFAULT_CONFIG;
  });

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isNewPromptModalOpen, setIsNewPromptModalOpen] = useState(false);
  const [newPromptName, setNewPromptName] = useState('');

  // --- State: UI & Layout ---

  const [layout, setLayout] = useState<LayoutState>({
    sidebarWidth: 400,
    systemPromptHeight: 200,
    inputTableHeight: 300
  });

  const [rowHeights, setRowHeights] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Record<string, TestResult>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });

  // --- Computed ---

  const activePromptMeta = useMemo(() => 
    savedPrompts.find(p => p.id === activePromptId) || savedPrompts[0]
  , [savedPrompts, activePromptId]);

  // Check if current config differs from the saved version
  const isDirty = useMemo(() => {
    if (!activePromptMeta) return true;
    const currentStr = JSON.stringify(config);
    const savedConfig: Config = {
      apiKey: activePromptMeta.apiKey,
      systemPrompt: activePromptMeta.systemPrompt,
      userPromptTemplate: activePromptMeta.userPromptTemplate,
      testCases: activePromptMeta.testCases
    };
    return JSON.stringify(savedConfig) !== currentStr;
  }, [config, activePromptMeta]);

  // --- Effects ---

  // Auto-save WIP (Work In Progress) to local storage so refresh doesn't lose data
  useEffect(() => {
    localStorage.setItem('gemini_runner_v5_config', JSON.stringify(config));
  }, [config]);

  // Persist Prompts Library
  useEffect(() => {
    localStorage.setItem('gemini_runner_prompts', JSON.stringify(savedPrompts));
  }, [savedPrompts]);

  // Persist Active ID
  useEffect(() => {
    localStorage.setItem('gemini_runner_active_id', activePromptId);
  }, [activePromptId]);

  // --- Handlers: Prompts ---

  const handleSave = () => {
    setSavedPrompts(prev => prev.map(p => {
      if (p.id === activePromptId) {
        return {
          ...p,
          ...config,
          updatedAt: Date.now()
        };
      }
      return p;
    }));
  };

  const handleCreatePrompt = () => {
    if (!newPromptName.trim()) return;
    const newId = crypto.randomUUID();
    const newPrompt: SavedPrompt = {
      ...DEFAULT_CONFIG,
      apiKey: config.apiKey, // Convenience: Copy API key
      id: newId,
      name: newPromptName,
      updatedAt: Date.now()
    };
    
    setSavedPrompts(prev => [...prev, newPrompt]);
    setActivePromptId(newId);
    setConfig(newPrompt);
    setIsNewPromptModalOpen(false);
    setNewPromptName('');
    setIsMenuOpen(false);
  };

  const handleLoadPrompt = (id: string) => {
    const target = savedPrompts.find(p => p.id === id);
    if (!target) return;
    
    if (isDirty && !confirm("You have unsaved changes. Discard them?")) return;

    setActivePromptId(id);
    setConfig({
      apiKey: target.apiKey,
      systemPrompt: target.systemPrompt,
      userPromptTemplate: target.userPromptTemplate,
      testCases: target.testCases
    });
    setIsMenuOpen(false);
  };

  const handleDeletePrompt = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm("Delete this prompt?")) return;
    
    const newPrompts = savedPrompts.filter(p => p.id !== id);
    setSavedPrompts(newPrompts);

    if (activePromptId === id && newPrompts.length > 0) {
      setActivePromptId(newPrompts[0].id);
      setConfig(newPrompts[0]);
    } else if (newPrompts.length === 0) {
      const def = { ...DEFAULT_PROMPT, id: crypto.randomUUID(), updatedAt: Date.now() };
      setSavedPrompts([def]);
      setActivePromptId(def.id);
      setConfig(def);
    }
  };

  // --- Handlers: Logic ---

  const draggingRef = useRef<{ 
    type: 'sidebar' | 'systemPrompt' | 'inputTable' | 'row', 
    id?: string,
    startX: number, 
    startY: number, 
    startVal: number 
  } | null>(null);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const { type, id, startX, startY, startVal } = draggingRef.current;

      if (type === 'sidebar') {
        const delta = e.clientX - startX;
        setLayout(prev => ({ ...prev, sidebarWidth: Math.max(250, Math.min(800, startVal + delta)) }));
      } else if (type === 'systemPrompt') {
        const delta = e.clientY - startY;
        setLayout(prev => ({ ...prev, systemPromptHeight: Math.max(100, Math.min(800, startVal + delta)) }));
      } else if (type === 'inputTable') {
        const delta = e.clientY - startY;
        setLayout(prev => ({ ...prev, inputTableHeight: Math.max(100, Math.min(800, startVal + delta)) }));
      } else if (type === 'row' && id) {
        const delta = e.clientY - startY;
        setRowHeights(prev => ({ ...prev, [id]: Math.max(36, startVal + delta) }));
      }
    };

    const handleMouseUp = () => {
      draggingRef.current = null;
      document.body.style.cursor = 'default';
      document.body.style.userSelect = 'auto';
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const startResize = (type: 'sidebar' | 'systemPrompt' | 'inputTable', e: React.MouseEvent) => {
    e.preventDefault();
    document.body.style.userSelect = 'none';
    
    let startVal = 0;
    if (type === 'sidebar') startVal = layout.sidebarWidth;
    if (type === 'systemPrompt') startVal = layout.systemPromptHeight;
    if (type === 'inputTable') startVal = layout.inputTableHeight;

    draggingRef.current = { type, startX: e.clientX, startY: e.clientY, startVal };
    document.body.style.cursor = type === 'sidebar' ? 'col-resize' : 'row-resize';
  };

  const startRowResize = (id: string, currentHeight: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    document.body.style.userSelect = 'none';
    draggingRef.current = { type: 'row', id, startX: e.clientX, startY: e.clientY, startVal: currentHeight };
    document.body.style.cursor = 'row-resize';
  };

  const variables = useMemo(() => {
    const matches = config.userPromptTemplate.matchAll(/\{\{([\w\d]+)\}\}/g);
    const vars = new Set<string>();
    for (const match of matches) vars.add(match[1]);
    return Array.from(vars);
  }, [config.userPromptTemplate]);

  const addTestCase = () => {
    const newCase: TestCase = { id: crypto.randomUUID(), values: {} };
    variables.forEach(v => newCase.values[v] = '');
    setConfig(prev => ({ ...prev, testCases: [...prev.testCases, newCase] }));
  };

  const updateTestCase = (id: string, key: string, value: string) => {
    setConfig(prev => ({
      ...prev,
      testCases: prev.testCases.map(tc => tc.id === id ? { ...tc, values: { ...tc.values, [key]: value } } : tc)
    }));
  };

  const removeTestCase = (id: string) => {
    setConfig(prev => ({ ...prev, testCases: prev.testCases.filter(tc => tc.id !== id) }));
  };

  const runTests = async () => {
    if (!config.apiKey) return alert('OpenRouter API Key is required');
    setIsRunning(true);
    setResults({});
    setProgress({ completed: 0, total: config.testCases.length });

    const queue = [...config.testCases];
    const CONCURRENCY = 3;
    let index = 0;

    const worker = async () => {
      while (index < queue.length) {
        const currentCase = queue[index++];
        let prompt = config.userPromptTemplate;
        for (const [key, val] of Object.entries(currentCase.values)) {
          prompt = prompt.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), val);
        }

        const startTime = Date.now();
        try {
          const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${config.apiKey}`,
              'HTTP-Referer': 'http://localhost:5173',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              model: 'google/gemini-3-pro-preview',
              messages: [
                { role: 'system', content: config.systemPrompt },
                { role: 'user', content: prompt }
              ],
              temperature: 1,
              top_p: 0.95,
              reasoning: {
                effort: 'high'
              }
            })
          });
          const data = await response.json();
          const outputText = data.error ? `Error: ${data.error.message}` : data.choices?.[0]?.message?.content || 'No output';
          const status = data.error ? 'error' : 'success';
          
          setResults(prev => ({ ...prev, [currentCase.id]: { id: currentCase.id, status, output: outputText, latency: Date.now() - startTime } }));
        } catch (err: any) {
          setResults(prev => ({ ...prev, [currentCase.id]: { id: currentCase.id, status: 'error', output: err.message, latency: Date.now() - startTime } }));
        } finally {
          setProgress(prev => ({ ...prev, completed: prev.completed + 1 }));
        }
      }
    };

    await Promise.all(Array(Math.min(CONCURRENCY, queue.length)).fill(null).map(() => worker()));
    setIsRunning(false);
  };

  return (
    <div className="app-container">
      {/* SIDEBAR */}
      <div className="sidebar" style={{ width: layout.sidebarWidth }}>
        <div className="sidebar-content">
          
          {/* HEADER: LOGO + PROMPT MANAGER */}
          <div className="sidebar-top-bar">
            <div className="brand">
              <Zap size={20} color="#3b82f6" />
              <span>Gemini Batch</span>
            </div>
            
            <div style={{display: 'flex', gap: '0.5rem'}}>
               {/* PROMPTS MENU */}
               <div className="prompt-menu-container">
                <button 
                  className={`btn-icon ${isMenuOpen ? 'active' : ''}`}
                  onClick={() => setIsMenuOpen(!isMenuOpen)}
                  title="Manage Prompts"
                >
                  <FolderOpen size={16} />
                  <span style={{maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>
                    {activePromptMeta?.name}
                  </span>
                  <ChevronDown size={12} />
                </button>

                {isMenuOpen && (
                  <div className="prompt-dropdown">
                    <div className="dropdown-header">
                      <span>Saved Prompts</span>
                      <button className="btn-icon-small" onClick={() => setIsNewPromptModalOpen(true)}>
                        <FilePlus size={14} />
                      </button>
                    </div>
                    <div className="dropdown-list">
                      {savedPrompts.map(p => (
                        <div 
                          key={p.id} 
                          className={`dropdown-item ${p.id === activePromptId ? 'active' : ''}`}
                          onClick={() => handleLoadPrompt(p.id)}
                        >
                          <span className="name">{p.name}</span>
                          <button className="delete-btn" onClick={(e) => handleDeletePrompt(e, p.id)}>
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* SAVE BUTTON */}
              <button 
                className={`btn-save ${isDirty ? 'dirty' : 'clean'}`} 
                onClick={handleSave}
                disabled={!isDirty}
                title={isDirty ? "Save changes" : "No changes to save"}
              >
                <Save size={16} />
              </button>
            </div>
          </div>

          {/* RUN BUTTON AREA */}
          <div style={{marginBottom: '1rem'}}>
             <button className="btn-primary full-width" onClick={runTests} disabled={isRunning || config.testCases.length === 0}>
              {isRunning ? `${progress.completed}/${progress.total}` : <><Play size={14} /> Run Batch</>}
            </button>
          </div>

          <div className="input-group">
            <label><Settings size={12} /> API Key</label>
            <input 
              type="password" 
              value={config.apiKey}
              onChange={e => setConfig({...config, apiKey: e.target.value})}
              placeholder="OpenRouter Key..." 
            />
          </div>

          <div style={{ height: layout.systemPromptHeight, display: 'flex', flexDirection: 'column', gap: '0.5rem', flexShrink: 0 }}>
            <label><LayoutTemplate size={12}/> System Instructions</label>
            <textarea
              value={config.systemPrompt}
              onChange={e => setConfig({...config, systemPrompt: e.target.value})}
              style={{flex: 1, resize: 'none'}}
            />
          </div>

          <div 
            className="resizer-horizontal" 
            onMouseDown={(e) => startResize('systemPrompt', e)}
          />

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.5rem', paddingTop: '0.5rem', minHeight: '100px' }}>
            <label>User Prompt Template</label>
            <textarea
              value={config.userPromptTemplate}
              onChange={e => setConfig({...config, userPromptTemplate: e.target.value})}
              style={{flex: 1, resize: 'none'}}
            />
          </div>
        </div>
      </div>

      <div 
        className="resizer-vertical" 
        onMouseDown={(e) => startResize('sidebar', e)}
      />

      <div className="main-content">
        
        {/* INPUT TABLE */}
        <div style={{ height: layout.inputTableHeight, display: 'flex', flexDirection: 'column' }}>
          <div className="panel-header">
            <span>Input Variables</span>
            <button className="btn-secondary" onClick={addTestCase}><Plus size={14} /> Add Row</button>
          </div>
          <div className="data-grid">
            <table>
              <thead>
                <tr>
                  <th style={{width: '40px', textAlign: 'center'}}>#</th>
                  {variables.map(v => (
                    <th key={v} style={{color: 'var(--accent)'}}>{v}</th>
                  ))}
                  <th style={{width: '40px'}}></th>
                </tr>
              </thead>
              <tbody>
                {config.testCases.map((tc, idx) => {
                  const rowHeight = rowHeights[tc.id] || 36;
                  return (
                    <tr key={tc.id} style={{height: rowHeight}}>
                      <td style={{textAlign: 'center', color: 'var(--text-secondary)', verticalAlign: 'middle', position: 'relative'}}>
                        {idx + 1}
                        <div 
                          className="row-resizer"
                          onMouseDown={(e) => startRowResize(tc.id, rowHeight, e)}
                        />
                      </td>
                      {variables.map(v => (
                        <td key={v} style={{height: rowHeight}}>
                          <textarea
                            rows={1}
                            value={tc.values[v] || ''}
                            onChange={e => updateTestCase(tc.id, v, e.target.value)}
                            placeholder="..."
                          />
                        </td>
                      ))}
                      <td style={{verticalAlign: 'middle', textAlign: 'center'}}>
                        <button className="btn-secondary" style={{padding: '0.5rem', background: 'transparent', color: 'var(--delete)'}} onClick={() => removeTestCase(tc.id)}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div 
          className="resizer-horizontal" 
          onMouseDown={(e) => startResize('inputTable', e)}
        />

        {/* RESULTS TABLE */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#0b1120', minHeight: '100px' }}>
          <div className="panel-header">
            <span>Results</span>
          </div>
          <div className="data-grid">
            <table>
              <thead>
                <tr>
                  <th style={{width: '50px'}}>#</th>
                  {variables.map(v => <th key={v} style={{width:'15%'}}>{v}</th>)}
                  <th>Output (Gemini 3 Pro)</th>
                </tr>
              </thead>
              <tbody>
                {config.testCases.map((tc, idx) => {
                  const r = results[tc.id];
                  if (!r) return null;
                  return (
                    <tr key={tc.id}>
                      <td style={{textAlign: 'center', color: 'var(--text-secondary)'}}>{idx + 1}</td>
                      {variables.map(v => (
                        <td key={v} style={{color:'var(--text-secondary)', whiteSpace: 'pre-wrap'}}>{tc.values[v]}</td>
                      ))}
                      <td style={{whiteSpace: 'pre-wrap', fontFamily: 'monospace', padding: '1rem'}}>{r.output}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      {/* NEW PROMPT MODAL */}
      {isNewPromptModalOpen && (
        <div className="modal-overlay">
          <div className="modal">
            <h3>Create New Prompt</h3>
            <input 
              type="text" 
              autoFocus
              placeholder="Prompt Name (e.g. SQL Generator)"
              value={newPromptName}
              onChange={e => setNewPromptName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleCreatePrompt()}
            />
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setIsNewPromptModalOpen(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleCreatePrompt}>Create</button>
            </div>
          </div>
        </div>
      )}

      {/* CLICK OUTSIDE HANDLER FOR DROPDOWN (Simplistic) */}
      {isMenuOpen && <div className="click-outside" onClick={() => setIsMenuOpen(false)} />}
    </div>
  );
}
