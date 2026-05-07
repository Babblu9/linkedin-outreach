import { useState, useEffect } from 'react'
import { BrowserRouter as Router, Routes, Route, Link, useLocation } from 'react-router-dom'
import axios from 'axios'
import './App.css'

const API = 'http://localhost:3001/api'

function Nav() {
  const location = useLocation()
  const links = [
    { path: '/', label: 'Dashboard' },
    { path: '/campaigns', label: 'Campaigns' },
    { path: '/leads', label: 'Leads' },
    { path: '/activity', label: 'Activity' },
  ]
  return (
    <nav className="nav">
      <h1 className="nav-title">LinkedIn Outreach</h1>
      <div className="nav-links">
        {links.map(l => (
          <Link key={l.path} to={l.path} className={location.pathname === l.path ? 'active' : ''}>
            {l.label}
          </Link>
        ))}
      </div>
    </nav>
  )
}

function Dashboard() {
  const [stats, setStats] = useState(null)
  useEffect(() => { axios.get(`${API}/stats`).then(r => setStats(r.data)) }, [])
  if (!stats) return <p>Loading...</p>
  return (
    <div className="page">
      <h2>Dashboard</h2>
      <div className="stats-grid">
        <div className="stat-card">
          <h3>{stats.totalLeads}</h3>
          <p>Total Leads</p>
        </div>
        <div className="stat-card">
          <h3>{stats.totalConnected}</h3>
          <p>Connected</p>
        </div>
        <div className="stat-card">
          <h3>{stats.totalMessages}</h3>
          <p>Messages Sent</p>
        </div>
        <div className="stat-card">
          <h3>{stats.today.connections_sent}</h3>
          <p>Today's Connections</p>
        </div>
        <div className="stat-card">
          <h3>{stats.today.messages_sent}</h3>
          <p>Today's Messages</p>
        </div>
        <div className="stat-card">
          <h3>{stats.today.profiles_viewed}</h3>
          <p>Today's Profile Views</p>
        </div>
      </div>
      <h3>Weekly Activity</h3>
      <table className="table">
        <thead><tr><th>Date</th><th>Connections</th><th>Messages</th><th>Views</th></tr></thead>
        <tbody>
          {stats.weeklyStats.map(d => (
            <tr key={d.date}><td>{d.date}</td><td>{d.connections_sent}</td><td>{d.messages_sent}</td><td>{d.profiles_viewed}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Campaigns() {
  const [campaigns, setCampaigns] = useState([])
  const [form, setForm] = useState({ name: '', search_url: '', connection_note: '' })
  const [showSequence, setShowSequence] = useState(null)
  const [sequences, setSequences] = useState([])
  const [seqForm, setSeqForm] = useState({ message_template: '', delay_days: 1 })

  useEffect(() => { loadCampaigns() }, [])

  const loadCampaigns = () => axios.get(`${API}/campaigns`).then(r => setCampaigns(r.data))

  const createCampaign = async (e) => {
    e.preventDefault()
    await axios.post(`${API}/campaigns`, form)
    setForm({ name: '', search_url: '', connection_note: '' })
    loadCampaigns()
  }

  const runAction = async (action, campaign_id) => {
    try {
      await axios.post(`${API}/actions/${action}`, { campaign_id, limit: 10, max_pages: 3 })
      alert(`${action} completed!`)
    } catch(e) { alert(`Error: ${e.response?.data?.error || e.message}`) }
  }

  const loadSequences = async (id) => {
    setShowSequence(id)
    const r = await axios.get(`${API}/campaigns/${id}/sequences`)
    setSequences(r.data)
  }

  const addSequence = async (e) => {
    e.preventDefault()
    await axios.post(`${API}/campaigns/${showSequence}/sequences`, { ...seqForm, step_number: sequences.length })
    setSeqForm({ message_template: '', delay_days: 1 })
    loadSequences(showSequence)
  }

  return (
    <div className="page">
      <h2>Campaigns</h2>
      <form onSubmit={createCampaign} className="form">
        <input placeholder="Campaign Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} required />
        <input placeholder="LinkedIn Search URL" value={form.search_url} onChange={e => setForm({...form, search_url: e.target.value})} required />
        <textarea placeholder="Connection note (use {{name}}, {{company}})" value={form.connection_note} onChange={e => setForm({...form, connection_note: e.target.value})} />
        <button type="submit">Create Campaign</button>
      </form>

      <div className="campaign-list">
        {campaigns.map(c => (
          <div key={c.id} className="campaign-card">
            <h3>{c.name}</h3>
            <p className="status">{c.status}</p>
            <div className="actions">
              <button onClick={() => runAction('scrape', c.id)}>Scrape Leads</button>
              <button onClick={() => runAction('view-profiles', c.id)}>View Profiles</button>
              <button onClick={() => runAction('connect', c.id)}>Send Connections</button>
              <button onClick={() => runAction('message', c.id)}>Run Messages</button>
              <button onClick={() => loadSequences(c.id)}>Sequences</button>
            </div>
          </div>
        ))}
      </div>

      {showSequence && (
        <div className="sequences-panel">
          <h3>Message Sequence</h3>
          {sequences.map((s, i) => (
            <div key={s.id} className="sequence-step">
              <strong>Step {i + 1}</strong> (wait {s.delay_days}d): {s.message_template}
            </div>
          ))}
          <form onSubmit={addSequence} className="form">
            <textarea placeholder="Message template (use {{name}}, {{company}})" value={seqForm.message_template} onChange={e => setSeqForm({...seqForm, message_template: e.target.value})} required />
            <input type="number" placeholder="Delay (days)" value={seqForm.delay_days} onChange={e => setSeqForm({...seqForm, delay_days: parseInt(e.target.value)})} min="1" />
            <button type="submit">Add Step</button>
          </form>
        </div>
      )}
    </div>
  )
}

function Leads() {
  const [leads, setLeads] = useState([])
  const [campaigns, setCampaigns] = useState([])
  const [filter, setFilter] = useState('')

  useEffect(() => {
    axios.get(`${API}/campaigns`).then(r => setCampaigns(r.data))
    loadLeads()
  }, [])

  const loadLeads = (campaign_id) => {
    const params = campaign_id ? `?campaign_id=${campaign_id}` : ''
    axios.get(`${API}/leads${params}`).then(r => setLeads(r.data))
  }

  return (
    <div className="page">
      <h2>Leads ({leads.length})</h2>
      <select onChange={e => { setFilter(e.target.value); loadLeads(e.target.value) }}>
        <option value="">All Campaigns</option>
        {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <table className="table">
        <thead><tr><th>Name</th><th>Headline</th><th>Location</th><th>Status</th><th>Connection</th></tr></thead>
        <tbody>
          {leads.map(l => (
            <tr key={l.id}>
              <td><a href={l.profile_url} target="_blank">{l.name}</a></td>
              <td>{l.headline}</td>
              <td>{l.location}</td>
              <td>{l.status}</td>
              <td>{l.connection_status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Activity() {
  const [activity, setActivity] = useState([])
  useEffect(() => { axios.get(`${API}/activity`).then(r => setActivity(r.data)) }, [])
  return (
    <div className="page">
      <h2>Activity Log</h2>
      <table className="table">
        <thead><tr><th>Time</th><th>Action</th><th>Details</th></tr></thead>
        <tbody>
          {activity.map(a => (
            <tr key={a.id}><td>{new Date(a.created_at).toLocaleString()}</td><td>{a.action_type}</td><td>{a.details}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function App() {
  return (
    <Router>
      <Nav />
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/campaigns" element={<Campaigns />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/activity" element={<Activity />} />
      </Routes>
    </Router>
  )
}

export default App
