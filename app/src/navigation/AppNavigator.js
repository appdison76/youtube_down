import React from 'react';
import { Alert } from 'react-native';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import SearchScreen from '../screens/SearchScreen';
import FavoritesScreen from '../screens/FavoritesScreen';
import DownloadsScreen from '../screens/DownloadsScreen';
import VideoSearchScreen from '../screens/VideoSearchScreen';
import MusicRecognitionScreen from '../screens/MusicRecognitionScreen';
import SettingsScreen from '../screens/SettingsScreen';
import FoundSongsScreen from '../screens/FoundSongsScreen';
import PlayerScreen from '../screens/PlayerScreen';
import ToneScreen from '../screens/ToneScreen';
import SongGroupScreen from '../screens/SongGroupScreen';
import ImportPlaylistsScreen from '../screens/ImportPlaylistsScreen';
import MiniPlayer, { withMiniPlayer } from '../components/MiniPlayer';
import { C } from '../theme';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { normalizeYoutubeNavigationUrl } from '../utils/youtubeShare';
import { onOpenedMusic } from '../services/openedMusic';
import { onFindWidget } from '../services/player';
import { noteUse } from '../services/usage';

const navTheme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: C.accent, background: C.bg, card: C.bar, text: C.text, border: C.line },
};

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const Settings = withMiniPlayer(SettingsScreen);
const FoundSongs = withMiniPlayer(FoundSongsScreen);
const SongGroup = withMiniPlayer(SongGroupScreen);
const ImportPlaylists = withMiniPlayer(ImportPlaylistsScreen);

const renderTabBar = (props) => (
  <>
    <MiniPlayer />
    <BottomTabBar {...props} />
  </>
);

function MainTabs() {
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage];
  
  const getTabTitle = (routeName) => {
    switch (routeName) {
      case 'VideoSearch':
        return t.tabSearch;
      case 'Search':
        return t.tabSave;
      case 'Downloads':
        return t.tabMyFiles;
      case 'Favorites':
        return t.tabFavorites;
      case 'MusicRecognition':
        return t.tabMusicRecognition;
      default:
        return '';
    }
  };
  
  return (
    <Tab.Navigator
      tabBar={renderTabBar}
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          let iconName;

          if (route.name === 'VideoSearch') {
            iconName = focused ? 'search' : 'search-outline';
          } else if (route.name === 'Search') {
            iconName = focused ? 'save' : 'save-outline';
          } else if (route.name === 'Favorites') {
            iconName = focused ? 'star' : 'star-outline';
          } else if (route.name === 'Downloads') {
            iconName = focused ? 'headset' : 'headset-outline';
          } else if (route.name === 'MusicRecognition') {
            iconName = focused ? 'musical-notes' : 'musical-notes-outline';
          }

          return <Ionicons name={iconName} size={size} color={color} />;
        },
        tabBarLabel: getTabTitle(route.name),
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.sub,
        tabBarStyle: { backgroundColor: C.bar, borderTopColor: C.line },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        headerShown: false, // 커스텀 헤더 사용
      })}
    >
      <Tab.Screen 
        name="MusicRecognition" 
        component={MusicRecognitionScreen}
      />
      <Tab.Screen 
        name="VideoSearch" 
        component={VideoSearchScreen}
      />
      <Tab.Screen 
        name="Search" 
        component={SearchScreen}
      />
      <Tab.Screen 
        name="Downloads" 
        component={DownloadsScreen}
      />
      <Tab.Screen 
        name="Favorites" 
        component={FavoritesScreen}
      />
    </Tab.Navigator>
  );
}

export default function AppNavigator({ initialUrl }) {
  const { currentLanguage } = useLanguage();
  const t = React.useRef(null);
  t.current = translations[currentLanguage] || translations.ko;
  const navigationRef = React.useRef();
  const [isReady, setIsReady] = React.useState(false);
  const lastProcessedUrl = React.useRef(null);
  const lastTimestamp = React.useRef(null);

  React.useEffect(() => {
    console.log('[AppNavigator] effect', { isReady, initialUrl: initialUrl ? `${String(initialUrl).slice(0, 50)}...` : initialUrl });
    if (isReady && initialUrl) {
      // URL과 타임스탬프 추출
      const urlParts = initialUrl.split('?t=');
      const urlWithoutTimestamp = urlParts[0];
      const timestamp = urlParts[1] ? parseInt(urlParts[1]) : null;
      
      // 타임스탬프가 다르면 무조건 업데이트 (새로운 공유)
      const isNewShare = timestamp !== null && lastTimestamp.current !== timestamp;
      
      // 같은 URL이고 타임스탬프도 같으면 스킵 (단, 새로운 공유는 제외)
      if (!isNewShare && lastProcessedUrl.current === urlWithoutTimestamp && lastTimestamp.current === timestamp) {
        console.log('[AppNavigator] Same URL and timestamp, skipping:', urlWithoutTimestamp);
        return;
      }
      
      // 새 URL이면 이전 값 업데이트
      lastProcessedUrl.current = urlWithoutTimestamp;
      lastTimestamp.current = timestamp;
      try {
        console.log('[AppNavigator] Processing initialUrl:', initialUrl);

        let urlToNavigate = null;

        // initialUrl이 문자열인 경우
        if (typeof initialUrl === 'string') {
          urlToNavigate = initialUrl;
        }
        // initialUrl이 객체인 경우 (expo-linking에서 받은 경우)
        else if (initialUrl && initialUrl.url) {
          urlToNavigate = initialUrl.url;
        }

        if (urlToNavigate) {
          console.log('[AppNavigator] Navigating to Search with URL:', urlToNavigate);
          // URL 정리 (공백 제거)
          urlToNavigate = urlToNavigate.trim();
          
          // exp+app:// 스킴에서 실제 URL 추출
          if (urlToNavigate.startsWith('exp+app://') || urlToNavigate.startsWith('exp://')) {
            try {
              const urlObj = new URL(urlToNavigate);
              const urlParam = urlObj.searchParams.get('url');
              if (urlParam) {
                urlToNavigate = decodeURIComponent(urlParam);
                console.log('[AppNavigator] Extracted URL from exp+app://:', urlToNavigate);
              }
            } catch (e) {
              console.warn('[AppNavigator] Failed to parse exp+app:// URL:', e);
              // exp+app://?url= 형식에서 직접 추출 시도
              const urlMatch = urlToNavigate.match(/[?&]url=([^&]+)/);
              if (urlMatch) {
                urlToNavigate = decodeURIComponent(urlMatch[1]);
                console.log('[AppNavigator] Extracted URL using regex:', urlToNavigate);
              }
            }
          }
          
          urlToNavigate = normalizeYoutubeNavigationUrl(urlToNavigate);
          console.log('[AppNavigator] 정규화된 URL:', urlToNavigate);
          
          noteUse('link'); // 다른 앱에서 공유한 링크
          // 강제로 네비게이션 (항상 새로운 파라미터로 업데이트)
          const newTimestamp = Date.now();
          const newParams = { url: urlToNavigate, timestamp: newTimestamp, forceUpdate: true };
          
          // 한 번만 navigate (깜빡임 방지)
          navigationRef.current?.navigate('Main', {
            screen: 'Search',
            params: newParams,
          });
        } else {
          console.log('[AppNavigator] No valid URL found in:', initialUrl);
        }
      } catch (error) {
        console.error('[AppNavigator] Deep linking navigation error:', error);
      }
    }
  }, [isReady, initialUrl]);

  React.useEffect(() => {
    if (!isReady) return undefined;
    return onFindWidget(() => navigationRef.current?.navigate('Main', { screen: 'MusicRecognition', params: { findAt: Date.now() } }));
  }, [isReady]);

  // 다른 앱에서 음악 파일을 열거나 공유했을 때
  React.useEffect(() => {
    if (!isReady) return undefined;
    return onOpenedMusic(() => navigationRef.current?.navigate('Player'), () => Alert.alert(t.current.notice, t.current.openedFailed));
  }, [isReady]);

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      onReady={() => setIsReady(true)}
    >
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
        }}
      >
        <Stack.Screen 
          name="Main" 
          component={MainTabs}
        />
        <Stack.Screen 
          name="Settings" 
          component={Settings}
        />
        <Stack.Screen 
          name="FoundSongs" 
          component={FoundSongs}
        />
        <Stack.Screen name="SongGroup" component={SongGroup} />
        <Stack.Screen name="ImportPlaylists" component={ImportPlaylists} />
        <Stack.Screen name="Tone" component={ToneScreen} />
        <Stack.Screen name="Player" component={PlayerScreen} options={{ animation: 'slide_from_bottom' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
