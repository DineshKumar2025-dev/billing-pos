/**
 * Shared application UI for Windows, Android, and iOS.
 *
 * @format
 */

import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { queryClient } from './data/net/queryClient';
import { ActivityIndicator, StatusBar, StyleSheet, View } from 'react-native';
import { openDatabase, subscribeOutbox } from './data/local/database';
import { readLogin, saveLogin, syncOfflineFor } from './data/net/apiClient';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { WorkspaceView } from './layout/view/WorkspaceView';
import { HomeView } from './pages/home/view/HomeView';
import type { LoginResult } from './pages/login/model/LoginModel';
import { LoginView } from './pages/login/view/LoginView';
import { syncEmployeeOffline } from './pages/employees/model/EmployeeOfflineModel';
import { SuperAdminPage } from './pages/superAdmin/SuperAdminPage';
import { clearSession, loadSession, saveSession } from './session/session';
import { resetStoreCache, setStoreContext, syncStoreOnce, writeOfflineRealm } from './shared/storeData';
import { AQUA } from './shared/theme';

type AppShell = 'super' | 'home' | 'workspace';

function shellFor(role: string): AppShell {
  const value = role.trim().toLowerCase();
  if (value === 'superadmin' || value === 'super admin') {
    return 'super';
  }
  if (value === 'home') {
    return 'home';
  }
  return 'workspace';
}

function App() {
  const [session, setSession] = useState<LoginResult | null>(null);
  const [ready, setReady] = useState(false);
  const [shell, setShell] = useState<AppShell>('home');

  async function signOut() {
    await clearSession();
    resetStoreCache();
    queryClient.clear();
    setSession(null);
    setShell('home');
  }

  useEffect(() => {
    let active = true;
    openDatabase().then(() => loadSession()).then(async saved => {
      if (!active) {
        return;
      }
      if (saved) {
        setSession(saved);
        setShell(shellFor(saved.role));
      }
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!session) {
      return;
    }
    let active = true;
    (async () => {
      try {
        await syncOfflineFor(session.email);
        if (!active) {
          return;
        }
        await syncStoreOnce(session.schema_name, session.store_id || 0);
        await syncEmployeeOffline(session.schema_name, session.store_id || 0, session.role);
      } catch {
        // The screen keeps the saved copy when the server cannot be reached.
      }
    })();
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!session) {
      return;
    }
    return subscribeOutbox(() => {
      void writeOfflineRealm();
    });
  }, [session]);

  function handleSignIn(result: LoginResult) {
    const previous = readLogin();
    const sameStore =
      !!previous
      && previous.email === result.email
      && (previous.schema_name || '') === (result.schema_name || '')
      && Number(previous.store_id || 0) === Number(result.store_id || 0);
    if (!sameStore) {
      resetStoreCache();
    }
    setStoreContext(result.schema_name || '', result.store_id || 0);
    saveLogin({
      ok: true,
      email: result.email,
      role: result.role,
      schema_name: result.schema_name || '',
      store_id: result.store_id || 0,
    });
    setSession(result);
    setShell(shellFor(result.role));
    void saveSession(result);
  }

  function openHome() {
    setShell('home');
  }

  function openWorkspace() {
    setShell('workspace');
  }

  if (!ready) {
    return (
      <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />
        <View style={styles.boot}>
          <ActivityIndicator color={AQUA.primary} size="large" />
        </View>
      </SafeAreaProvider>
      </QueryClientProvider>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
    <SafeAreaProvider>
      <View style={styles.app}>
      <StatusBar barStyle="dark-content" />
      {!session ? (
        <LoginView onSignIn={handleSignIn} />
      ) : shell === 'super' ? (
        <SuperAdminPage
          email={session.email}
          onOpenHome={openHome}
          onSignOut={signOut}
        />
      ) : shell === 'home' ? (
        <HomeView
          session={session}
          onSignOut={signOut}
          onOpenWorkspace={openWorkspace}
        />
      ) : (
        <WorkspaceView onSignOut={signOut} session={session} />
      )}
      </View>
    </SafeAreaProvider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  boot: {
    alignItems: 'center',
    backgroundColor: AQUA.page,
    flex: 1,
    justifyContent: 'center',
  },
});

export default App;
