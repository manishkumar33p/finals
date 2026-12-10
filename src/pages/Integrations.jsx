
import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { collection, getDocs } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { db, firebaseApp } from '../services/firebase.js';

const items = [
  ['Facebook', 'Facebook Lead Ads', 'facebook'],
  ['Instagram', 'Instagram Lead Ads', 'instagram'],
  ['Google Ads', 'Google Ads Lead Forms', 'google_ads'],
  ['WhatsApp', 'WhatsApp Business Cloud API', 'whatsapp'],
  ['Messenger', 'Facebook Messenger', 'messenger'],
  ['Instagram Messaging', 'Instagram Direct Messages', 'instagram_messaging'],
  ['Website Forms', 'Website enquiry tracking', 'website']
];

export default function Integrations() {
  const { profile } = useAuth();
  const [config, setConfig] = useState({});
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');

  const functions = getFunctions(firebaseApp, 'asia-south1');

  async function loadIntegrations() {
    if (!profile?.companyId) {
      setLoading(false);
      return;
    }

    try {
      const snapshot = await getDocs(
        collection(db, 'companies', profile.companyId, 'integrations')
      );

      setConfig(
        Object.fromEntries(snapshot.docs.map(d => [d.id, d.data()]))
      );
    } catch (e) {
      console.error(e);
      setError('Integration status could not be loaded.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadIntegrations();
  }, [profile?.companyId]);

  async function connectMeta() {
    setError('');
    setConnecting(true);

    try {
      const startMetaOAuth = httpsCallable(functions, 'startMetaOAuth');
      const result = await startMetaOAuth();
      const url = result.data?.url;

      if (!url || !url.startsWith('https://www.facebook.com/')) {
        throw new Error('Facebook authorization URL was not returned.');
      }

      window.location.assign(url);
    } catch (e) {
      console.error('Meta connection error:', e);
      setError(e.message || 'Meta connection could not be started.');
      setConnecting(false);
    }
  }

  const isOwner = ['owner', 'admin'].includes(profile?.role);
  const state = id => {
    const item = config[id] || {};
    return item.connected
      ? 'Connected'
      : item.configured || item.status === 'configured'
        ? 'Configured - test pending'
        : 'Not connected';
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">CHANNEL CONNECTIONS</p>
          <h1>Integrations</h1>
          <p className="muted">
            Connect your business channels to receive leads in your CRM.
          </p>
        </div>
      </div>

      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="integration-top">
          <div>
            <h2>Facebook Lead Ads</h2>
            <p className="muted">
              Connect your own Facebook account and select your business Page.
            </p>
          </div>
          <span className={'status ' + (config.facebook?.connected ? 'converted' : '')}>
            {config.facebook?.connected ? 'Connected' : 'Not connected'}
          </span>
        </div>

        {config.facebook?.pageName && (
          <p>Connected Page: <b>{config.facebook.pageName}</b></p>
        )}

        {isOwner ? (
          <button
            className="primary-btn"
            onClick={connectMeta}
            disabled={connecting}
          >
            {connecting ? 'Connecting...' : 'Connect Meta / Facebook'}
          </button>
        ) : (
          <p className="muted">
            Only your company owner or admin can connect Meta.
          </p>
        )}

        {error && (
          <p style={{ color: '#dc2626', marginTop: 12 }}>{error}</p>
        )}
      </section>

      <div className="integration-grid">
        {items.filter(x => x[2] !== 'facebook').map(([name, desc, id]) => (
          <article className="panel" key={id}>
            <div className="integration-top">
              <h2>{name}</h2>
              <span className={'status ' + (config[id]?.connected ? 'converted' : '')}>
                {loading ? 'Loading...' : state(id)}
              </span>
            </div>
            <p>{desc}</p>
            <p className="tiny muted">
              Setup and connection status for this company.
            </p>
          </article>
        ))}
      </div>

      <section className="panel" style={{ marginTop: 18 }}>
        <h2>Firebase status</h2>
        <p className="muted">
          Your CRM uses Firebase Authentication and Firestore.
          Private Meta credentials are stored on the server.
        </p>
      </section>
    </>
  );
}
