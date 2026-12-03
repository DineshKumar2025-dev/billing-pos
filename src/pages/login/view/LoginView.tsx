import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import type { LoginResult } from '../model/LoginModel';
import { useLoginViewModel } from '../viewmodel/LoginViewModel';

type LoginViewProps = {
  onSignIn: (result: LoginResult) => void;
};

export function LoginView({ onSignIn }: LoginViewProps) {
  const login = useLoginViewModel(onSignIn);

  return (
    <View style={styles.screen}>
      <View style={styles.card}>
        <View style={styles.logo}>
          <View style={styles.logoInner} />
        </View>
        <Text style={styles.kicker}>Billing</Text>
        <Text style={styles.title}>Sign in</Text>
        <Text style={styles.subtitle}>
          Sign in with your username and password.
        </Text>

        <Text style={styles.label}>Username</Text>
        <TextInput
          accessibilityLabel="Username"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!login.loading}
          onChangeText={login.setUsername}
          placeholder="username"
          placeholderTextColor="#8a96a8"
          style={styles.input}
          value={login.username}
        />

        <Text style={styles.label}>Password</Text>
        <TextInput
          accessibilityLabel="Password"
          editable={!login.loading}
          onChangeText={login.setPassword}
          placeholder="Password"
          placeholderTextColor="#8a96a8"
          secureTextEntry
          style={styles.input}
          value={login.password}
        />

        {login.error ? <Text style={styles.error}>{login.error}</Text> : null}

        <Pressable
          accessibilityRole="button"
          disabled={login.loading}
          onPress={login.submit}
          style={({ pressed }) => [
            styles.button,
            pressed || login.loading ? styles.buttonPressed : null,
          ]}>
          {login.loading ? <ActivityIndicator color="#ffffff" size="small" /> : null}
          <Text style={styles.buttonText}>{login.loading ? 'Signing in' : 'Sign in'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    alignItems: 'center',
    backgroundColor: AQUA.page,
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  card: {
    maxWidth: 420,
    width: '100%',
  },
  logo: {
    alignItems: 'center',
    alignSelf: 'center',
    borderColor: AQUA.primary,
    borderRadius: 16,
    borderWidth: 3,
    height: 72,
    justifyContent: 'center',
    marginBottom: 18,
    width: 72,
  },
  logoInner: {
    backgroundColor: AQUA.primary,
    height: 22,
    width: 22,
  },
  kicker: {
    color: AQUA.primary,
    fontSize: 14,
    fontWeight: '500',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  title: {
    color: '#152033',
    fontSize: 36,
    fontWeight: '500',
    marginTop: 12,
  },
  subtitle: {
    color: '#4d5b73',
    fontSize: 16,
    lineHeight: 24,
    marginBottom: 28,
    marginTop: 8,
  },
  label: {
    color: '#152033',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  input: {
    backgroundColor: AQUA.card,
    borderColor: '#d5deea',
    borderRadius: 12,
    borderWidth: 1,
    color: '#152033',
    fontSize: 16,
    marginBottom: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  error: {
    color: '#d21b45',
    fontSize: 14,
    marginBottom: 12,
  },
  button: {
    alignItems: 'center',
    backgroundColor: AQUA.primary,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
    marginTop: 4,
    paddingVertical: 14,
  },
  buttonPressed: {
    opacity: 0.9,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '500',
  },
});
