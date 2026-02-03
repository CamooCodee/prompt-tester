import { useState, useEffect, useMemo } from 'react';
import { Play, Settings, Plus, Trash2, Download, Zap, Terminal } from 'lucide-react';
import './App.css';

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

const DEFAULT_CONFIG: Config = {
  apiKey: '',
  systemPrompt: 'You are a helpful coding assistant. Be concise.',
  userPromptTemplate: 'Explain {{topic}} to a {{audience}} level student.',
  testCases: [
    { id: '1', values: { topic: 'Recursion', audience: '5th grade' } },
    { id: '2', values: { topic: 'Redux', audience: 'Senior Dev' } }
  ]
};

export default function App() {
  const [config, setConfig] = useState<Config>(() => {
    const saved = localStorage.getItem('gemini_runner_v2_config');
    return saved ? JSON.parse(saved) : DEFAULT_CONFIG;
  });
  
  const [results, setResults] = useState<Record<string, TestResult>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });

  useEffect(() => {
    localStorage.setItem('gemini_runner_v2_config', JSON.stringify(config));
  }, [config]);

  // Extract variables like {{name}} from the prompt template
  const variables = useMemo(() => {
    const matches = config.userPromptTemplate.matchAll(/\{\{([\w\d]+)\}\}/g);
    const vars = new Set<string>();
    for (const match of matches) {
      vars.add(match[1]);
    }
    return Array.from(vars);
  }, [config.userPromptTemplate]);

  const addTestCase = () => {
    const newCase: TestCase = {
      id: crypto.randomUUID(),
      values: {}
    };
    // Pre-fill existing variables with empty strings
    variables.forEach(v => newCase.values[v] = '');
    setConfig(prev => ({ ...prev, testCases: [...prev.testCases, newCase] }));
  };

  const updateTestCase = (id: string, key: string, value: string) => {
    setConfig(prev => ({
      ...prev,
      testCases: prev.testCases.map(tc => 
        tc.id === id ? { ...tc, values: { ...tc.values, [key]: value } } : tc
      )
    }));
  };

  const removeTestCase = (id: string) => {
    setConfig(prev => ({
      ...prev,
      testCases: prev.testCases.filter(tc => tc.id !== id)
    }));
    // Also clean up result
    const newResults = { ...results };
    delete newResults[id];
    setResults(newResults);
  };

  const interpolate = (template: string, vars: Record<string, string>) => {
    return template.replace(/\{\{([\w\d]+)\}\}/g, (_, key) => vars[key] || `{{${key}}}`);
  };

  const runTests = async () => {
    if (!config.apiKey) {
      alert('OpenRouter API Key is required');
      return;
    }

    setIsRunning(true);
    setResults({});
    setProgress({ completed: 0, total: config.testCases.length });

    // Initialize pending states
    const initialResults: Record<string, TestResult> = {};
    config.testCases.forEach(tc => {
      initialResults[tc.id] = { id: tc.id, output: '', status: 'pending', latency: 0 };
    });
    setResults(initialResults);

    const queue = [...config.testCases];
    const CONCURRENCY = 3;
    let index = 0;

    const worker = async () => {
      while (index < queue.length) {
        const currentCase = queue[index++];
        const prompt = interpolate(config.userPromptTemplate, currentCase.values);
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
              ]
            })
          });

          const data = await response.json();
          const endTime = Date.now();

          if (data.error) throw new Error(data.error.message || 'API Error');
          const outputText = data.choices?.[0]?.message?.content || 'No output';

          setResults(prev => ({
            ...prev,
            [currentCase.id]: {
              id: currentCase.id,
              status: 'success',
              output: outputText,
              latency: endTime - startTime
            }
          }));

        } catch (err: any) {
          setResults(prev => ({
            ...prev,
            [currentCase.id]: {
              id: currentCase.id,
              status: 'error',
              output: err.message,
              latency: Date.now() - startTime
            }
          }));
        } finally {
          setProgress(prev => ({ ...prev, completed: prev.completed + 1 }));
        }
      }
    };

    const workers = Array(Math.min(CONCURRENCY, queue.length))
      .fill(null)
      .map(() => worker());

    await Promise.all(workers);
    setIsRunning(false);
  };

  return (
    <div className="layout">
      {/* SIDEBAR */}
      <div className="sidebar">
        <div className="logo">
          <Zap size={24} color="#3b82f6" />
          <span>PromptForge</span>
        </div>

        <div className="input-group">
          <label><Settings size={12} /> OpenRouter API Key</label>
          <input 
            type="password" 
            value={config.apiKey}
            onChange={e => setConfig({...config, apiKey: e.target.value})}
            placeholder="sk-or-..." 
          />
        </div>

        <div className="input-group" style={{ flexGrow: 1 }}>
          <label>System Instructions</label>
          <textarea
            style={{ height: '100%', resize: 'none' }}
            value={config.systemPrompt}
            onChange={e => setConfig({...config, systemPrompt: e.target.value})}
          />
        </div>

        <div className="input-group" style={{ flexGrow: 2 }}>
          <label>User Prompt Template</label>
          <div style={{color: 'var(--text-secondary)', fontSize: '0.75rem', marginBottom: '0.5rem'}}>
            Use <code style={{color: 'var(--accent)'}}>{'{{variable}}'}</code> to create input columns.
          </div>
          <textarea
            style={{ height: '100%', resize: 'none' }}
            value={config.userPromptTemplate}
            onChange={e => setConfig({...config, userPromptTemplate: e.target.value})}
          />
        </div>

        <button 
          className="btn-primary" 
          onClick={runTests} 
          disabled={isRunning || config.testCases.length === 0}
        >
          {isRunning ? `Running (${progress.completed}/${progress.total})...` : <><Play size={18} /> Run Batch</>}
        </button>
      </div>

      {/* MAIN CONTENT */}
      <div className="main-content">
        
        {/* TOP PANEL: INPUT MATRIX */}
        <div className="input-section panel">
          <div className="panel-header">
            <span>Input Variables</span>
            <button className="btn-secondary" onClick={addTestCase}><Plus size={16} /> Add Case</button>
          </div>
          <div className="data-grid">
            <table>
              <thead>
                <tr>
                  <th style={{width: '40px'}}>#</th>
                  {variables.length > 0 ? variables.map(v => (
                    <th key={v}><span className="variable-badge">{v}</span></th>
                  )) : <th>No Variables Detected</th>}
                  <th style={{width: '40px'}}></th>
                </tr>
              </thead>
              <tbody>
                {config.testCases.map((tc, index) => (
                  <tr key={tc.id}>
                    <td style={{textAlign: 'center', color: 'var(--text-secondary)'}}>{index + 1}</td>
                    {variables.length > 0 ? variables.map(v => (
                      <td key={v}>
                        <input 
                          type="text" 
                          value={tc.values[v] || ''}
                          onChange={e => updateTestCase(tc.id, v, e.target.value)}
                          placeholder={`Enter ${v}...`}
                        />
                      </td>
                    )) : (
                      <td style={{color: 'var(--text-secondary)', fontStyle: 'italic', padding: '1rem'}}>
                        Add variables to your prompt template (e.g., {'{{topic}}'}) to start.
                      </td>
                    )}
                    <td style={{textAlign: 'center'}}>
                      <button className="btn-icon btn-danger" onClick={() => removeTestCase(tc.id)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* BOTTOM PANEL: RESULTS */}
        <div className="results-section panel">
          <div className="panel-header">
            <span>Results (Gemini 3 Pro)</span>
            {Object.keys(results).length > 0 && (
              <span style={{fontSize: '0.75rem', fontWeight: 400, opacity: 0.7}}>
                Completed in {Object.values(results).reduce((acc, curr) => acc + curr.latency, 0)}ms (cumulative)
              </span>
            )}
          </div>
          <div className="data-grid">
             {Object.keys(results).length === 0 ? (
                <div className="empty-state">
                  <Terminal size={48} style={{opacity: 0.2}} />
                  <p>Run the batch to see generated outputs here.</p>
                </div>
             ) : (
              <table>
                <thead>
                  <tr>
                    <th style={{width: '50px'}}>#</th>
                    {variables.map(v => (
                      <th key={v} style={{width: '15%'}}>{v}</th>
                    ))}
                    <th>Output</th>
                    <th style={{width: '100px'}}>Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {config.testCases.map((tc, idx) => {
                    const result = results[tc.id];
                    if (!result) return null;
                    return (
                      <tr key={tc.id}>
                        <td style={{textAlign: 'center', color: 'var(--text-secondary)'}}>{idx + 1}</td>
                        {variables.map(v => (
                          <td key={v} style={{verticalAlign: 'top', padding: '1rem', color: 'var(--text-secondary)'}}>
                            {tc.values[v]}
                          </td>
                        ))}
                        <td className="output-cell" style={{verticalAlign: 'top'}}>
                          {result.status === 'pending' && <span style={{color: 'var(--accent)'}}>Thinking...</span>}
                          {result.status === 'error' && <span style={{color: 'var(--error)'}}>Error: {result.output}</span>}
                          {result.status === 'success' && <pre>{result.output}</pre>}
                        </td>
                        <td style={{verticalAlign: 'top', padding: '1rem', color: 'var(--text-secondary)'}}>
                          {result.status === 'success' && `${result.latency}ms`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
             )}
          </div>
        </div>

      </div>
    </div>
  );
}
