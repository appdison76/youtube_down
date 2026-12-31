import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
  Animated,
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Linking,
  ScrollView,
  Image,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av';
import { pausePlayer } from '../services/player';
import AdBanner from '../components/AdBanner';
import { C } from '../theme';
import { Screen, AppHeader, IconButton, PillButton, GlowRing, SoundBars } from '../components/ui';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../locales/translations';
import { searchVideos } from '../services/downloadService';
import { removeFavorite, isFavorite, getFavorites, addFoundSong, setFoundSongVideo } from '../services/database';
import { addFavoriteWithGroup } from '../components/FavoriteGroupSheet';
import { fetchWithFallback } from '../config/api';
import { useRemoteSettings } from '../services/remoteSettings';
import { countUse, noteUse } from '../services/usage';
import { setListening } from '../services/updateCheck';
import NoticeBand from '../components/NoticeBand';
import SongActions from '../components/SongActions';
import { listenTo } from '../services/listenApps';
import ACRCloudModule from '../modules/ACRCloudModule';
import ShazamModule from '../modules/ShazamModule';
import { 
  sendRecognitionNotification, 
  sendRecognitionFailedNotification,
  setupNotificationListeners,
  requestNotificationPermission 
} from '../services/notifications';
import { texts } from '../locales/current';

// 찾은 노래를 목록에 쌓는다. 실패해도 노래 찾기는 그대로 된다
const keepFoundSong = (song) => addFoundSong(song).catch((e) => {
  console.warn('[MusicRecognitionScreen] addFoundSong', e?.message || e);
  return null;
});

export default function MusicRecognitionScreen({ navigation, route }) {
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage];
  const adEvery = useRemoteSettings().ads.listEvery;
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [recognitionResult, setRecognitionResult] = useState(null);
  const [youtubeResults, setYoutubeResults] = useState([]);
  const [recognitionError, setRecognitionError] = useState(null); // 인식 실패 메시지
  
  // recognitionResult 상태 변경 추적
  useEffect(() => {
    console.log('[MusicRecognitionScreen] 🔄 recognitionResult changed:', recognitionResult);
    console.log('[MusicRecognitionScreen] 🔄 recognitionResult type:', typeof recognitionResult);
    console.log('[MusicRecognitionScreen] 🔄 recognitionResult is truthy:', !!recognitionResult);
    if (recognitionResult) {
      console.log('[MusicRecognitionScreen] ✅ Recognition result is set - UI should update');
      console.log('[MusicRecognitionScreen] 📝 Title:', recognitionResult.title);
      console.log('[MusicRecognitionScreen] 📝 Artist:', recognitionResult.artist);
      console.log('[MusicRecognitionScreen] 📝 Album:', recognitionResult.album);
      console.log('[MusicRecognitionScreen] 🎨 UI should render result area now');
    } else {
      console.log('[MusicRecognitionScreen] ⚠️ recognitionResult is null/undefined - UI will not show result');
    }
  }, [recognitionResult]);
  const [loadingYoutube, setLoadingYoutube] = useState(false);
  const [recording, setRecording] = useState(null);
  const [listenSeconds, setListenSeconds] = useState(0);
  const [favorites, setFavorites] = useState(new Set()); // 즐겨찾기 ID Set
  // 내부 소리 모드 제거 - 주변 소리 모드만 사용
  const useInternalAudio = false;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const circleAnims = useRef([0, 1, 2, 3, 4].map(() => ({ scale: new Animated.Value(0.6), opacity: new Animated.Value(0.4) }))).current;
  const recordingTimeoutRef = useRef(null);
  const appStateRef = useRef(AppState.currentState);
  const recognitionResultRef = useRef(null); // 시간이 지나 끝날 때 최신 결과를 보기 위함
  recognitionResultRef.current = recognitionResult;
  const runIdRef = useRef(0); // 듣기를 시작·중지할 때마다 바뀌는 번호 (중지한 듣기가 다시 이어지지 않게)
  const cancelShazamWaitRef = useRef(null);
  const shouldContinueRecognitionRef = useRef(true); // 인식 계속 여부 플래그

  // ACRCloud 초기화 및 이벤트 리스너 설정
  useEffect(() => {
    const initializeACRCloud = async () => {
      try {
        // ✅ ACRCloudModule이 존재하는지 먼저 확인
        if (!ACRCloudModule) {
          console.warn('[MusicRecognitionScreen] ⚠️ ACRCloudModule not available, skipping initialization');
          return;
        }

        if (Platform.OS !== 'android') {
          console.log('[MusicRecognitionScreen] Skipping ACRCloud initialization (not Android)');
          return;
        }

        console.log('[MusicRecognitionScreen] Initializing ACRCloud...');
        console.log('[MusicRecognitionScreen] Platform.OS:', Platform.OS);
        console.log('[MusicRecognitionScreen] ACRCloudModule:', ACRCloudModule);
        console.log('[MusicRecognitionScreen] useInternalAudio:', useInternalAudio);
        
        // ACRCloud 프로젝트 정보
        const accessKey = 'b01665eac8c9b3032f229e8cb9a3e702';
        const accessSecret = 'T4GxjwxQZ9nngfwLmyu3hy20Fp2jJGVqLI4nCvD7';
        const host = 'identify-ap-southeast-1.acrcloud.com';
        
        // 주변 소리 모드만 사용 (마이크 모드) - 안전하게 처리
        try {
          if (ACRCloudModule.setInternalAudioMode) {
            await ACRCloudModule.setInternalAudioMode(false);
            console.log('[MusicRecognitionScreen] Audio mode: Microphone (external sound)');
          }
        } catch (audioModeError) {
          console.warn('[MusicRecognitionScreen] ⚠️ Failed to set audio mode:', audioModeError.message);
          // 오디오 모드 설정 실패해도 계속 진행
        }
        
        // ACRCloud가 초기화되지 않았을 때만 초기화 - 안전하게 처리
        try {
          const isInitialized = await ACRCloudModule.isInitialized();
          console.log('[MusicRecognitionScreen] Is initialized:', isInitialized);
          
          if (!isInitialized) {
            console.log('[MusicRecognitionScreen] Calling initialize...');
            const initResult = await ACRCloudModule.initialize(accessKey, accessSecret, host);
            console.log('[MusicRecognitionScreen] Initialize result:', initResult);
            
            if (initResult) {
              console.log('[MusicRecognitionScreen] ✅ ACRCloud initialized successfully');
            } else {
              console.warn('[MusicRecognitionScreen] ⚠️ ACRCloud initialization returned false');
            }
          } else {
            console.log('[MusicRecognitionScreen] ACRCloud already initialized');
          }
        } catch (initError) {
          console.warn('[MusicRecognitionScreen] ⚠️ ACRCloud initialization error (non-fatal):', initError.message);
          // 초기화 실패해도 앱은 계속 실행
        }

        // Shazam 1순위 사용 시: 서버에서 토큰 받아 초기화
        if (ShazamModule?.isAvailable?.()) {
          try {
            const res = await fetchWithFallback('/api/shazam-token');
            if (res.ok) {
              const data = await res.json();
              if (data?.token && ShazamModule.initialize) {
                const ok = await ShazamModule.initialize(data.token);
                console.log('[MusicRecognitionScreen] Shazam initialize:', ok ? '✅' : '⚠️');
              }
            }
          } catch (shazamErr) {
            console.warn('[MusicRecognitionScreen] Shazam token fetch/init failed (ACRCloud fallback):', shazamErr?.message);
          }
        }
      } catch (error) {
        // ✅ 첫 설치 시 권한이 없어서 실패할 수 있으므로 에러를 조용히 처리
        // 개발 빌드에서도 LogBox에 표시되지 않도록 console.warn 사용
        // 사용자가 버튼을 눌렀을 때 권한 요청 후 다시 초기화 시도
        console.warn('[MusicRecognitionScreen] ⚠️ ACRCloud initialization skipped (will retry when user starts recognition):', error.message);
      }
    };

    // ✅ 개발 빌드에서 크래시 방지를 위해 약간의 지연 후 초기화
    const initTimeout = setTimeout(() => {
      initializeACRCloud().catch(error => {
        console.warn('[MusicRecognitionScreen] ⚠️ ACRCloud initialization failed (non-fatal):', error.message);
      });
    }, 500); // 500ms 지연으로 앱이 완전히 마운트된 후 초기화

    // ACRCloud 이벤트 리스너 설정
    // Expo Modules에서는 모듈에서 직접 addListener를 사용해야 합니다
    let recognitionResultListener = null;
    let recognitionErrorListener = null;
    let volumeChangedListener = null;

    try {
      if (Platform.OS === 'android' && ACRCloudModule && typeof ACRCloudModule.addListener === 'function') {
        console.log('[MusicRecognitionScreen] Setting up event listeners...');
        console.log('[MusicRecognitionScreen] ACRCloudModule:', ACRCloudModule);
        console.log('[MusicRecognitionScreen] 📝 Registering event listeners using Expo Modules...');
      
      // Expo Modules에서는 모듈에서 직접 addListener를 사용
      // 1. 인식 결과 리스너 (이벤트 이름: onRecognitionResult)
      recognitionResultListener = ACRCloudModule.addListener('onRecognitionResult', (result) => {
          console.log('[MusicRecognitionScreen] ✅✅✅ Recognition result received:', result);
          console.log('[MusicRecognitionScreen] ✅ Event name matches: onRecognitionResult');
          console.log('[MusicRecognitionScreen] 📝 Result data:', JSON.stringify(result));
          console.log('[MusicRecognitionScreen] 📝 Result title:', result?.title);
          console.log('[MusicRecognitionScreen] 📝 Result artist:', result?.artist);
          console.log('[MusicRecognitionScreen] 📊 Result score (confidence):', result?.score);
          console.log('[MusicRecognitionScreen] 📊 Result playOffset:', result?.playOffset);
          
          // 타임아웃 제거
          if (recordingTimeoutRef.current) {
            clearTimeout(recordingTimeoutRef.current);
            recordingTimeoutRef.current = null;
          }
          
          // 백그라운드 모드에서는 인식 계속 (새 곡을 찾을 때까지)
          // 인식 중지하지 않음
          
          // 상태 업데이트 (강제로 UI 갱신)
          const newResult = {
            title: result.title || '',
            artist: result.artist || '',
            album: result.album || '',
            score: result.score, // 신뢰도 점수 저장
            playOffset: result.playOffset, // 재생 오프셋 저장
            similar: !!result.similar, // 똑같은 음원이 아니라 멜로디로 찾은 노래
          };
          
          // 🔥 신뢰도 점수 로그만 남기기 (알림 팝업 제거)
          if (result?.score !== undefined && result.score >= 0) {
            if (result.score < 50) {
              console.warn('[MusicRecognitionScreen] ⚠️ Low confidence score detected:', result.score);
              console.warn('[MusicRecognitionScreen] ⚠️ Result may be inaccurate. Please try again.');
            } else if (result.score < 70) {
              console.log('[MusicRecognitionScreen] ⚠️ Moderate confidence score:', result.score);
              console.log('[MusicRecognitionScreen] 💡 If result seems wrong, try recognizing at a different part of the song');
            } else {
              console.log('[MusicRecognitionScreen] ✅ Good confidence score:', result.score);
            }
          }
          
          console.log('[MusicRecognitionScreen] 📝 Setting recognition result:', newResult);
          console.log('[MusicRecognitionScreen] 📝 Result title:', newResult.title);
          console.log('[MusicRecognitionScreen] 📝 Result artist:', newResult.artist);
          
          // 상태 업데이트 (React가 리렌더링하도록)
          setIsRecognizing(false);
          setRecognitionResult(newResult);
          setRecognitionError(null); // 인식 성공 시 에러 메시지 초기화
          const foundSong = keepFoundSong(newResult);
          countUse('find-ok', newResult.similar);
          
          console.log('[MusicRecognitionScreen] ✅ State updated - UI should refresh now');
          
          // 인식 중지 (알림 발송 전에 중지)
          if (ACRCloudModule && ACRCloudModule.stopRecognizing) {
            ACRCloudModule.stopRecognizing().catch(err => {
              console.error('[MusicRecognitionScreen] Error stopping recognition:', err);
            });
          }
          
          // Foreground Service 중지 (알림이 사라지도록)
          if (Platform.OS === 'android') {
            try {
              const { MusicRecognitionService } = NativeModules;
              if (MusicRecognitionService) {
                MusicRecognitionService.stopService();
                console.log('[MusicRecognitionScreen] ✅ Foreground Service stopped (recognition completed)');
              }
            } catch (error) {
              console.warn('[MusicRecognitionScreen] ⚠️ Failed to stop Foreground Service:', error);
            }
          }
          
          // 항상 백그라운드 모드로 동작: 알림 발송
          const isBackground = appStateRef.current !== 'active';
          console.log('[MusicRecognitionScreen] 📱 Background mode: Sending notification');
          sendRecognitionNotification(newResult.title, newResult.artist, {
            title: newResult.title,
            artist: newResult.artist,
            album: newResult.album,
          });
          
          // 인식 완료 후 자동 재시작하지 않음
          // 알림 발송 시점에 인식을 중지하므로, 사용자가 앱에 들어오지 않아도 인식은 중지됨
          // 다음 곡을 찾으려면 사용자가 다시 인식 버튼을 눌러야 함
          console.log('[MusicRecognitionScreen] ✅ Recognition completed and stopped. Waiting for user action.');
          
          // YouTube에서 검색 (샤잠처럼 자동으로 검색 결과 표시)
          if (result.title && result.artist) {
            console.log('[MusicRecognitionScreen] 🔍 Searching YouTube:', result.title, result.artist);
            searchOnYouTube(result.title, result.artist, foundSong);
          } else if (result.title) {
            console.log('[MusicRecognitionScreen] 🔍 Searching YouTube (title only):', result.title);
            searchOnYouTube(result.title, '', foundSong);
          } else {
            console.warn('[MusicRecognitionScreen] ⚠️ No title or artist, skipping YouTube search');
          }
        });
        console.log('[MusicRecognitionScreen] ✅ Listener registered: onRecognitionResult');
        console.log('[MusicRecognitionScreen] ✅ Listener object:', recognitionResultListener);

        // 2. 인식 에러 리스너 (이벤트 이름: onRecognitionError)
        recognitionErrorListener = ACRCloudModule.addListener('onRecognitionError', (error) => {
          // "No result" (code 1001)는 정상적인 실패 케이스이므로 에러가 아닌 정보로 처리
          const isNoResult = error?.code === 1001 || error?.error === 'No result';
          
          if (isNoResult) {
            console.log('[MusicRecognitionScreen] ℹ️ Recognition completed with no result (code 1001)');
            console.log('[MusicRecognitionScreen] ℹ️ This is a normal failure case, not an error');
          } else {
            console.error('[MusicRecognitionScreen] ❌ Recognition error received:', error);
            console.error('[MusicRecognitionScreen] ❌ Event name matches: onRecognitionError');
          }
          
          // 타임아웃 제거
          if (recordingTimeoutRef.current) {
            clearTimeout(recordingTimeoutRef.current);
            recordingTimeoutRef.current = null;
          }
          
          // 인식 중지
          if (ACRCloudModule && ACRCloudModule.stopRecognizing) {
            ACRCloudModule.stopRecognizing().catch(err => {
              console.error('[MusicRecognitionScreen] Error stopping recognition:', err);
            });
          }
          
          // Foreground Service 중지
          if (Platform.OS === 'android') {
            try {
              const { MusicRecognitionService } = NativeModules;
              if (MusicRecognitionService) {
                MusicRecognitionService.stopService();
                console.log('[MusicRecognitionScreen] ✅ Foreground Service stopped (recognition error)');
              }
            } catch (error) {
              console.warn('[MusicRecognitionScreen] ⚠️ Failed to stop Foreground Service:', error);
            }
          }
          
          setIsRecognizing(false);
          
          // 에러 메시지 처리
          // "No result" (code 1001)는 ACRCloud DB에 해당 음악이 없다는 의미
          // 다른 에러는 일반적인 인식 실패 메시지 표시
          let errorMessage;
          if (isNoResult) {
            // ACRCloud DB에 없는 경우
            errorMessage = texts().musicRecognitionNoResult;
          } else {
            // 다른 에러 (마이크 문제, 음악 재생 안 됨 등)
            errorMessage = texts().musicRecognitionFailed;
          }
          
          // 화면에 에러 메시지 표시 (Alert 대신)
          setRecognitionError(errorMessage);
          countUse('find-fail');
          
          // 알림 발송 (백그라운드에서도 알림 받을 수 있도록)
          sendRecognitionFailedNotification(errorMessage);
        });
        console.log('[MusicRecognitionScreen] ✅ Listener registered: onRecognitionError');

        // 3. 볼륨 변화 리스너 (이벤트 이름: onVolumeChanged) - 마이크 작동 여부 확인용
        volumeChangedListener = ACRCloudModule.addListener('onVolumeChanged', (data) => {
          // 볼륨이 0보다 클 때만 로그 출력 (볼륨이 0일 때는 이벤트가 오지 않도록 네이티브에서 처리)
          if (data.volume > 0.0) {
            console.log('[MusicRecognitionScreen] 🔊 🔊 🔊 Volume changed:', data.volume);
            console.log('[MusicRecognitionScreen] ✅ ✅ ✅ Microphone is working! Receiving audio input.');
            console.log('[MusicRecognitionScreen] 🔊 This confirms the microphone is capturing sound!');
            console.log('[MusicRecognitionScreen] 🔊 Event name matches: onVolumeChanged');
            
            // 볼륨이 0에 가까우면 경고 (앱이 포그라운드에 있을 때만)
            if (data.volume < 0.01 && appStateRef.current === 'active') {
              console.warn('[MusicRecognitionScreen] ⚠️ Volume is very low! Make sure music is playing loudly.');
              // 백그라운드에서는 알림을 표시하지 않음
            }
          }
        });
        console.log('[MusicRecognitionScreen] ✅ Listener registered: onVolumeChanged');
        console.log('[MusicRecognitionScreen] 📝 All event listeners registered successfully!');
        console.log('[MusicRecognitionScreen] 📝 If you see 🔊 Volume changed messages, microphone is working.');

        console.log('[MusicRecognitionScreen] ✅ Event listeners registered');
      } else {
        console.warn('[MusicRecognitionScreen] ⚠️ ACRCloudModule not available or addListener not supported');
      }
    } catch (listenerError) {
      console.warn('[MusicRecognitionScreen] ⚠️ Error setting up event listeners (non-fatal):', listenerError.message);
      // 이벤트 리스너 설정 실패해도 앱은 계속 실행
    }

    return () => {
      console.log('[MusicRecognitionScreen] Cleaning up...');
      clearTimeout(initTimeout);
      console.log('[MusicRecognitionScreen] Removing event listeners...');
      try {
        recognitionResultListener?.remove();
        recognitionErrorListener?.remove();
        volumeChangedListener?.remove();
      } catch (cleanupError) {
        console.warn('[MusicRecognitionScreen] ⚠️ Error removing listeners:', cleanupError.message);
      }
    };
  }, []); // 컴포넌트 마운트 시 한 번만 초기화

  // AppState 감지 (백그라운드/포그라운드 전환)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      console.log('[MusicRecognitionScreen] AppState changed:', appStateRef.current, '->', nextAppState);
      const prevState = appStateRef.current;
      appStateRef.current = nextAppState;
      
      // 포그라운드에서 백그라운드로 갔을 때: 인식 계속
      if (prevState === 'active' && nextAppState !== 'active') {
        console.log('[MusicRecognitionScreen] 📱 App went to background, continuing recognition...');
        shouldContinueRecognitionRef.current = true;
        if (isRecognizing) {
          console.log('[MusicRecognitionScreen] 📱 Recognition continues in background');
        }
      }
      
      // 백그라운드에서 포그라운드로 돌아왔을 때
      if (prevState !== 'active' && nextAppState === 'active') {
        console.log('[MusicRecognitionScreen] 📱 App returned to foreground');
        
        // 알림을 눌러서 돌아온 경우는 알림 리스너에서 이미 인식 중지 처리됨
        // 일반 앱 전환으로 돌아온 경우:
        // - 인식 결과가 있으면 → 인식 중지 (이미 결과가 나왔으니)
        // - 인식 결과가 없으면 → 인식 계속 (아직 결과가 없으니)
        if (isRecognizing) {
          if (recognitionResult) {
            // 인식 결과가 이미 있으면 중지
            console.log('[MusicRecognitionScreen] 📱 Recognition result exists, stopping recognition...');
            shouldContinueRecognitionRef.current = false;
            stopRecognition();
          } else {
            // 인식 결과가 없으면 계속 인식
            console.log('[MusicRecognitionScreen] 📱 No recognition result yet, continuing recognition...');
            shouldContinueRecognitionRef.current = true;
            // UI 상태 업데이트 (포그라운드에 있으므로 안전)
            setIsRecognizing(true);
          }
        }
      }
      
      // 이미 백그라운드에 있을 때는 인식 계속
      if (nextAppState !== 'active' && prevState !== 'active') {
        shouldContinueRecognitionRef.current = true;
        if (isRecognizing) {
          console.log('[MusicRecognitionScreen] 📱 App in background, continuing recognition...');
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [isRecognizing]);

  // 알림 리스너 설정
  useEffect(() => {
    const notificationListeners = setupNotificationListeners(
      (notification) => {
        console.log('[MusicRecognitionScreen] 📬 Notification received:', notification);
      },
      (response) => {
        console.log('[MusicRecognitionScreen] 📬 Notification tapped:', response);
        const data = response.notification.request.content.data;
        
        // 음악 인식 결과 알림인 경우
        if (data?.type === 'recognition') {
          // 인식 중지 (알림을 눌러서 돌아왔으므로)
          console.log('[MusicRecognitionScreen] 🛑 Stopping recognition (notification tapped)');
          shouldContinueRecognitionRef.current = false; // 인식 계속 플래그 비활성화
          if (isRecognizing) {
            stopRecognition();
          }
          
          // 결과 표시
          setRecognitionResult({
            title: data.title || '',
            artist: data.artist || '',
            album: data.album || '',
          });
          
          // YouTube 검색
          if (data.title) {
            searchOnYouTube(data.title, data.artist || '');
          }
          
          // 음악 인식 화면으로 이동
          navigation.navigate('MusicRecognition');
        }
      }
    );

    return () => {
      notificationListeners.remove();
    };
  }, [navigation]);

  // 알림 권한 요청
  useEffect(() => {
    requestNotificationPermission().then(hasPermission => {
      if (hasPermission) {
        console.log('[MusicRecognitionScreen] ✅ Notification permission granted');
      } else {
        console.warn('[MusicRecognitionScreen] ⚠️ Notification permission not granted');
      }
    });
  }, []);

  // 녹음 중지 및 정리
  useEffect(() => {
    return () => {
      stopRecognition();
      if (recordingTimeoutRef.current) {
        clearTimeout(recordingTimeoutRef.current);
      }
    };
  }, []);

  // 펄스 애니메이션
  useEffect(() => {
    if (isRecognizing) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.04,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1000,
            useNativeDriver: true,
          }),
        ])
      );
      pulse.start();
      return () => pulse.stop();
    } else {
      pulseAnim.setValue(1);
    }
  }, [isRecognizing]);

  // 듣는 중에는 업데이트 화면으로 가리지 않게 알려 준다
  useEffect(() => {
    setListening(isRecognizing);
  }, [isRecognizing]);

  // 듣고 있는 시간(초) — 언제 끝날지는 정해져 있지 않아 올라가는 숫자로 보여준다
  useEffect(() => {
    if (!isRecognizing) return;
    setListenSeconds(0);
    const startedAt = Date.now();
    const timer = setInterval(() => setListenSeconds(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => clearInterval(timer);
  }, [isRecognizing]);

  // 샤잠 스타일 동심원 펄스 애니메이션
  useEffect(() => {
    if (!isRecognizing) {
      circleAnims.forEach(({ scale, opacity }) => {
        scale.setValue(1);
        opacity.setValue(0);
      });
      return;
    }
    const anims = circleAnims.map(({ scale, opacity }, i) => {
      const delay = i * 400;
      return Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.parallel([
            Animated.timing(scale, { toValue: 1.7, duration: 2000, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 0, duration: 2000, useNativeDriver: true }),
          ]),
          Animated.parallel([
            Animated.timing(scale, { toValue: 1, duration: 1, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 0.4, duration: 1, useNativeDriver: true }),
          ]),
        ]),
        { iterations: -1 }
      );
    });
    anims.forEach(a => a.start());
    return () => anims.forEach(a => a.stop());
  }, [isRecognizing]);

  // 마이크 권한 확인 및 요청 (Android)
  const requestMicrophonePermission = async () => {
    if (Platform.OS !== 'android') {
      // iOS는 expo-av 사용
      const { status } = await Audio.requestPermissionsAsync();
      return status === 'granted';
    }

    try {
      // Android 14+ (API 34+)에서는 FOREGROUND_SERVICE_MICROPHONE 권한도 필요
      const androidVersion = Platform.Version;
      const needsForegroundServicePermission = androidVersion >= 34; // Android 14+
      
      // 1. RECORD_AUDIO 권한 확인 및 요청
      let hasRecordAudio = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
      );

      console.log('[MusicRecognitionScreen] 🔍 Current RECORD_AUDIO permission status:', hasRecordAudio);

      if (!hasRecordAudio) {
        console.log('[MusicRecognitionScreen] 🎤 RECORD_AUDIO permission not granted, requesting...');
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          {
            title: t.musicRecognitionPermissionTitle,
            message: t.musicRecognitionPermissionMessage,
            buttonNeutral: t.later,
            buttonNegative: t.cancel,
            buttonPositive: t.allow,
          }
        );

        console.log('[MusicRecognitionScreen] 🎤 RECORD_AUDIO permission request result:', granted);

        if (granted === PermissionsAndroid.RESULTS.GRANTED) {
          hasRecordAudio = true;
          console.log('[MusicRecognitionScreen] ✅ RECORD_AUDIO permission granted');
        } else if (granted === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
          console.log('[MusicRecognitionScreen] ⚠️ RECORD_AUDIO permission denied with NEVER_ASK_AGAIN');
          Alert.alert(
            t.musicRecognitionPermissionTitle,
            t.musicRecognitionPermissionDeniedSettings,
            [
              { text: t.cancel, style: 'cancel' },
              { 
                text: t.openSettings, 
                onPress: () => {
                  Linking.openSettings();
                }
              },
            ]
          );
          return false;
        } else {
          console.log('[MusicRecognitionScreen] ❌ RECORD_AUDIO permission denied');
          return false;
        }
      }

      // 2. Android 14+에서는 FOREGROUND_SERVICE_MICROPHONE 권한도 확인 및 요청
      if (needsForegroundServicePermission) {
        const hasForegroundService = await PermissionsAndroid.check(
          'android.permission.FOREGROUND_SERVICE_MICROPHONE'
        );

        console.log('[MusicRecognitionScreen] 🔍 Current FOREGROUND_SERVICE_MICROPHONE permission status:', hasForegroundService);
        console.log('[MusicRecognitionScreen] 📱 Android version:', androidVersion);

        if (!hasForegroundService) {
          console.log('[MusicRecognitionScreen] 🎤 FOREGROUND_SERVICE_MICROPHONE permission not granted, requesting...');
          try {
            const granted = await PermissionsAndroid.request(
              'android.permission.FOREGROUND_SERVICE_MICROPHONE',
              {
                title: t.musicRecognitionPermissionTitle,
                message: t.micBackgroundPermission,
                buttonNeutral: t.later,
                buttonNegative: t.cancel,
                buttonPositive: t.allow,
              }
            );

            console.log('[MusicRecognitionScreen] 🎤 FOREGROUND_SERVICE_MICROPHONE permission request result:', granted);

            if (granted === PermissionsAndroid.RESULTS.GRANTED) {
              console.log('[MusicRecognitionScreen] ✅ FOREGROUND_SERVICE_MICROPHONE permission granted');
            } else {
              console.log('[MusicRecognitionScreen] ⚠️ FOREGROUND_SERVICE_MICROPHONE permission denied');
              // FOREGROUND_SERVICE_MICROPHONE 권한이 없어도 계속 진행 (일부 기기에서는 자동으로 부여될 수 있음)
              // 하지만 서비스 시작 시 에러가 발생할 수 있으므로 경고만 표시
            }
          } catch (err) {
            console.warn('[MusicRecognitionScreen] ⚠️ Error requesting FOREGROUND_SERVICE_MICROPHONE permission:', err);
            // 권한 요청 실패해도 계속 진행 (일부 기기에서는 자동으로 부여될 수 있음)
          }
        } else {
          console.log('[MusicRecognitionScreen] ✅ FOREGROUND_SERVICE_MICROPHONE permission already granted');
        }
      }

      // RECORD_AUDIO 권한이 있으면 성공
      return hasRecordAudio;
    } catch (err) {
      console.error('[MusicRecognitionScreen] ❌ Error requesting microphone permission:', err);
      return false;
    }
  };

  // 음악 인식 시작
  const startRecognition = async () => {
    countUse('find-start');
    pausePlayer(); // 앱에서 틀어 둔 노래가 찾는 소리에 섞이지 않게
    try {
      console.log('[MusicRecognitionScreen] 🎵 Starting music recognition...');
      console.log('[MusicRecognitionScreen] ========================================');
      console.log('[MusicRecognitionScreen] ⚠️ IMPORTANT: Make sure only ONE song is playing');
      console.log('[MusicRecognitionScreen] ⚠️ If multiple songs are playing, recognition may be inaccurate');
      console.log('[MusicRecognitionScreen] Step 1: Checking microphone permission...');
      
      const runId = ++runIdRef.current;

      // 인식 시작 시 플래그 활성화
      shouldContinueRecognitionRef.current = true;
      
      // 마이크 권한 확인 및 요청 (중요: 서비스 시작 전에 먼저 권한 확인 필요)
      // Android 14+ (targetSDK 36)에서는 FOREGROUND_SERVICE_MICROPHONE 사용 시 RECORD_AUDIO 권한이 먼저 필요
      const hasPermission = await requestMicrophonePermission();
      console.log('[MusicRecognitionScreen] Step 1 Result: Permission granted =', hasPermission);
      
      if (!hasPermission) {
        console.log('[MusicRecognitionScreen] ❌ Step 1 FAILED: Microphone permission denied by user');
        Alert.alert(
          t.notice,
          t.musicRecognitionPermissionDenied + '\n\n' + t.musicRecognitionPermissionSettingsPath,
          [
            { text: t.cancel, style: 'cancel' },
            { text: t.openSettings, onPress: () => {
              // 설정 앱 열기
              if (Platform.OS === 'android') {
                Linking.openSettings();
              }
            }},
          ]
        );
        return;
      }
      
      console.log('[MusicRecognitionScreen] ✅ Step 1: Microphone permission OK');
      
      // 권한 확인 후 Foreground Service 시작 (Android 14+에서는 권한이 있어야 서비스 시작 가능)
      if (Platform.OS === 'android') {
        try {
          const { MusicRecognitionService } = NativeModules;
          if (MusicRecognitionService) {
            MusicRecognitionService.startService();
            console.log('[MusicRecognitionScreen] ✅ Foreground Service started for background microphone access');
          }
        } catch (error) {
          console.warn('[MusicRecognitionScreen] ⚠️ Failed to start Foreground Service:', error);
          // Foreground Service 시작 실패해도 계속 진행 (권한 문제일 수 있음)
        }
      }
      
      // 알림 권한 확인 (백그라운드 모드에서 알림 발송을 위해 필요)
      const hasNotificationPermission = await requestNotificationPermission();
      if (!hasNotificationPermission) {
        console.warn('[MusicRecognitionScreen] ⚠️ Notification permission not granted, but continuing...');
      } else {
        console.log('[MusicRecognitionScreen] ✅ Notification permission OK');
      }
      
      console.log('[MusicRecognitionScreen] Step 2: Ensuring ACRCloud is initialized...');
      
      // ✅ 권한 확인 후 ACRCloud 초기화 확인 및 재시도
      if (Platform.OS === 'android' && ACRCloudModule) {
        const isInit = await ACRCloudModule.isInitialized?.();
        console.log('[MusicRecognitionScreen] ACRCloud initialized:', isInit);
        
        if (!isInit) {
          console.log('[MusicRecognitionScreen] ACRCloud not initialized, initializing now...');
          try {
            // ACRCloud 프로젝트 정보
            const accessKey = 'b01665eac8c9b3032f229e8cb9a3e702';
            const accessSecret = 'T4GxjwxQZ9nngfwLmyu3hy20Fp2jJGVqLI4nCvD7';
            const host = 'identify-ap-southeast-1.acrcloud.com';
            
            // 주변 소리 모드만 사용 (마이크 모드)
            if (ACRCloudModule.setInternalAudioMode) {
              await ACRCloudModule.setInternalAudioMode(false);
              console.log('[MusicRecognitionScreen] Audio mode: Microphone (external sound)');
            }
            
            const initResult = await ACRCloudModule.initialize(accessKey, accessSecret, host);
            console.log('[MusicRecognitionScreen] Initialize result:', initResult);
            
            if (!initResult) {
              console.error('[MusicRecognitionScreen] ❌ ACRCloud initialization failed');
              Alert.alert(t.error, t.recognizerInitFailed);
              setIsRecognizing(false);
              return;
            }
            
            console.log('[MusicRecognitionScreen] ✅ ACRCloud initialized successfully');
          } catch (error) {
            console.error('[MusicRecognitionScreen] ❌ Error initializing ACRCloud:', error);
            Alert.alert(t.error, t.recognizerInitFailed);
            setIsRecognizing(false);
            return;
          }
        } else {
          console.log('[MusicRecognitionScreen] ✅ ACRCloud already initialized');
        }
      }
      
      console.log('[MusicRecognitionScreen] Step 3: Checking recognition engine (Shazam → ACRCloud 2-way fallback)...');

      // 샤잠이 들은 소리. 샤잠이 못 찾으면 새로 듣지 않고 이걸로 ACRCloud에 한 번만 물어본다
      let heardAudio = null;

      // 2중 폴백: Shazam (1순위) → ACRCloud (2순위)
      if (Platform.OS === 'android' && ShazamModule?.isAvailable?.()) {
        try {
          console.log('[MusicRecognitionScreen] Step 3a: Trying Shazam first...');
          if (appStateRef.current === 'active') setIsRecognizing(true);
          let shazamSucceeded = false;
          const handleShazamResult = (result) => {
            if (shazamSucceeded) return;
            shazamSucceeded = true;
            if (recordingTimeoutRef.current) {
              clearTimeout(recordingTimeoutRef.current);
              recordingTimeoutRef.current = null;
            }
            const newResult = {
              title: result?.title || '',
              artist: result?.artist || '',
              album: result?.album || '',
            };
            setIsRecognizing(false);
            setRecognitionResult(newResult);
            setRecognitionError(null);
            const foundSong = keepFoundSong(newResult);
            countUse('find-ok');
            if (ACRCloudModule?.stopRecognizing) ACRCloudModule.stopRecognizing().catch(() => {});
            if (Platform.OS === 'android') {
              try {
                const { MusicRecognitionService } = NativeModules;
                if (MusicRecognitionService) MusicRecognitionService.stopService();
              } catch (_) {}
            }
            sendRecognitionNotification(newResult.title, newResult.artist, newResult);
            if (result?.title) searchOnYouTube(result.title, result?.artist || '', foundSong);
          };

          let resolveShazamWait = null;
          const shazamWaitPromise = new Promise((r) => { resolveShazamWait = r; });
          cancelShazamWaitRef.current = () => resolveShazamWait?.();
          const handleShazamResultWithResolve = (result) => {
            handleShazamResult(result);
            if (typeof resolveShazamWait === 'function') resolveShazamWait();
          };
          const shazamListener = ShazamModule.addListener?.('onRecognitionResult', handleShazamResultWithResolve);
          // 샤잠에 오류가 나면 15초를 다 기다리지 않고 바로 ACRCloud로 넘어간다
          const shazamErrorListener = ShazamModule.addListener?.('onRecognitionError', (e) => {
            console.log('[MusicRecognitionScreen] Shazam error, moving on to ACRCloud:', e?.error);
            resolveShazamWait?.();
          });
          let timeoutId = null;
          try {
            await ShazamModule.startRecognizing?.();
            timeoutId = setTimeout(() => resolveShazamWait?.(), 15000);
            await shazamWaitPromise;
          } finally {
            clearTimeout(timeoutId);
            shazamListener?.remove?.();
            shazamErrorListener?.remove?.();
          }
          await ShazamModule.stopRecognizing?.().catch(() => {});

          if (shazamSucceeded) {
            console.log('[MusicRecognitionScreen] ✅ Shazam recognition succeeded, not using ACRCloud');
            return;
          }
          heardAudio = await ShazamModule.takeHeardAudio?.().catch(() => null);
          console.log('[MusicRecognitionScreen] Step 3b: Shazam no result, falling back to ACRCloud...');
        } catch (shazamError) {
          console.log('[MusicRecognitionScreen] Shazam failed, using ACRCloud:', shazamError?.message);
        }
      } else {
        console.log('[MusicRecognitionScreen] Shazam not available, using ACRCloud directly');
      }

      // 그 사이 사용자가 중지를 눌렀으면 두 번째 방식으로 넘어가지 않는다
      if (runId !== runIdRef.current) {
        console.log('[MusicRecognitionScreen] 🛑 Stopped by user, not falling back');
        return;
      }

      // 이전 결과 초기화 (새 인식을 위해 - 샤잠처럼 매번 새로 시작)
      console.log('[MusicRecognitionScreen] 🔄 Clearing previous results for new recognition...');
      console.log('[MusicRecognitionScreen] 🔄 Previous result:', recognitionResult);
      console.log('[MusicRecognitionScreen] 🔄 Previous YouTube results count:', youtubeResults.length);
      
      // 이전 결과 완전히 초기화
      setRecognitionResult(null);
      setYoutubeResults([]);
      setLoadingYoutube(false);
      setRecognitionError(null); // 에러 메시지도 초기화
      
      // 타임아웃도 초기화
      if (recordingTimeoutRef.current) {
        clearTimeout(recordingTimeoutRef.current);
        recordingTimeoutRef.current = null;
      }
      
      // 🔥 이전 인식이 진행 중이면 먼저 완전히 중지 (버퍼 정리는 네이티브에서 처리)
      if (Platform.OS === 'android' && ACRCloudModule) {
        try {
          const wasRecognizing = await ACRCloudModule.isRecognizing?.();
          if (wasRecognizing) {
            console.log('[MusicRecognitionScreen] 🔄 Previous recognition in progress, stopping first...');
            await ACRCloudModule.stopRecognizing();
            // 버퍼 정리는 네이티브(startRecognizing)에서 처리하므로 여기서는 대기하지 않음
            console.log('[MusicRecognitionScreen] ✅ Previous recognition stopped (buffer will be cleared in native)');
          }
        } catch (error) {
          console.warn('[MusicRecognitionScreen] ⚠️ Error stopping previous recognition:', error);
          // 에러가 나도 계속 진행
        }
      }
      
      // 인식 시작 (포그라운드에 있을 때만 UI 상태 업데이트)
      // 백그라운드에서 UI 상태를 변경하면 에러가 발생할 수 있으므로 안전하게 처리
      if (appStateRef.current === 'active') {
        setIsRecognizing(true);
      }
      console.log('[MusicRecognitionScreen] ✅ State cleared, starting new recognition');

      if (Platform.OS === 'android' && ACRCloudModule) {
        // ACRCloud로 음악 인식 시작
        console.log('[MusicRecognitionScreen] Step 4: Starting ACRCloud recognition...');
        console.log('[MusicRecognitionScreen] ACRCloudModule:', ACRCloudModule);
        
        const startResult = heardAudio
          ? await ACRCloudModule.recognizeAudio(heardAudio, 48000)
          : await ACRCloudModule.startRecognizing();
        heardAudio = null;
        console.log('[MusicRecognitionScreen] Step 4: Start recognition result:', startResult);
        
        if (!startResult) {
          console.error('[MusicRecognitionScreen] ❌ Failed to start recognition');
          Alert.alert(
            t.notice || '알림',
            t.musicRecognitionStartError || '음악 인식을 시작할 수 없습니다.'
          );
          setIsRecognizing(false);
          return;
        }
        
        console.log('[MusicRecognitionScreen] ✅ Step 4: Recognition started successfully');
        console.log('[MusicRecognitionScreen] ⏳ Waiting for recognition result...');
        console.log('[MusicRecognitionScreen] 📱 Listening for onRecognitionResult event...');
        console.log('[MusicRecognitionScreen] ========================================');
        console.log('[MusicRecognitionScreen] 🔍 DEBUGGING INFO:');
        console.log('[MusicRecognitionScreen]   - Audio mode: Microphone (external sound)');
        console.log('[MusicRecognitionScreen]   - Make sure music is playing and microphone can hear it');
        console.log('[MusicRecognitionScreen] 🔍 Check logcat for "ACRCloudModule" tag');
        console.log('[MusicRecognitionScreen] 🔍 Look for "🔊 Volume changed" messages - if you see them, audio input is working');
        console.log('[MusicRecognitionScreen] 🚫 If NO volume messages appear, audio is NOT being received');
        console.log('[MusicRecognitionScreen] ========================================');
        
        // 최대 25초 후 자동 중지 (인식 결과를 받으면 자동으로 중지되므로 타임아웃은 백업용)
        recordingTimeoutRef.current = setTimeout(() => {
          console.log('[MusicRecognitionScreen] ⏰ Auto-stopping recognition after 25 seconds (no result received)');
          stopRecognition();
          
          // 결과가 없으면 화면에 에러 메시지 표시 및 알림 발송
          if (!recognitionResultRef.current) {
            const errorMessage = texts().musicRecognitionFailed;
            setRecognitionError(errorMessage);
            countUse('find-fail');
            sendRecognitionFailedNotification(errorMessage);
          }
        }, 25000); // 25초로 설정 (인식 결과를 받으면 자동 중지되므로)
      } else {
        // iOS 또는 ACRCloud가 없는 경우: expo-av로 녹음만 (실제 인식은 서버에서)
        const { recording: newRecording } = await Audio.Recording.createAsync(
          Audio.RecordingOptionsPresets.HIGH_QUALITY
        );
        setRecording(newRecording);
        console.log('[MusicRecognitionScreen] Recording started');

        // 최대 25초 후 자동 중지
        recordingTimeoutRef.current = setTimeout(async () => {
          await stopRecognition();
        }, 25000);
      }
    } catch (error) {
      console.error('[MusicRecognitionScreen] Error starting recognition:', error);
      Alert.alert(
        t.notice || '알림',
        t.musicRecognitionStartError || '음악 인식을 시작할 수 없습니다.'
      );
      setIsRecognizing(false);
    }
  };

  // 음악 인식 중지
  const stopRecognition = async () => {
    try {
      console.log('[MusicRecognitionScreen] 🛑 Stopping recognition...');
      
      // 인식 계속 플래그 비활성화
      shouldContinueRecognitionRef.current = false;
      runIdRef.current += 1;
      cancelShazamWaitRef.current?.();
      cancelShazamWaitRef.current = null;
      
      // Foreground Service 중지 (Android)
      if (Platform.OS === 'android') {
        try {
          const { MusicRecognitionService } = NativeModules;
          if (MusicRecognitionService) {
            MusicRecognitionService.stopService();
            console.log('[MusicRecognitionScreen] ✅ Foreground Service stopped');
          }
        } catch (error) {
          console.warn('[MusicRecognitionScreen] ⚠️ Failed to stop Foreground Service:', error);
        }
      }
      
      // 타임아웃 제거
      if (recordingTimeoutRef.current) {
        clearTimeout(recordingTimeoutRef.current);
        recordingTimeoutRef.current = null;
      }

      if (Platform.OS === 'android' && ACRCloudModule) {
        // ACRCloud로 음악 인식 중지
        await ACRCloudModule.stopRecognizing();
        console.log('[MusicRecognitionScreen] ✅ ACRCloud recognition stopped');
      }
      await ShazamModule?.stopRecognizing?.().catch(() => {});
      if (Platform.OS !== 'android' || !ACRCloudModule) {
        // expo-av 녹음 중지
        if (recording) {
          await recording.stopAndUnloadAsync();
          const uri = recording.getURI();
          console.log('[MusicRecognitionScreen] Recording stopped:', uri);
          setRecording(null);
        }
      }

      setIsRecognizing(false);
      console.log('[MusicRecognitionScreen] ✅ Ready for next recognition');
    } catch (error) {
      console.error('[MusicRecognitionScreen] ❌ Error stopping recognition:', error);
      Alert.alert(
        t.notice || '알림',
        t.musicRecognitionStopError || '음악 인식을 중지할 수 없습니다.'
      );
      setIsRecognizing(false);
    }
  };

  // YouTube에서 검색 (샤잠처럼 자동으로 검색)
  // foundSong: 방금 '내가 찾은 노래'에 쌓은 줄의 번호(Promise). 찾은 영상을 거기에 붙인다
  const searchOnYouTube = async (title, artist, foundSong = null) => {
    try {
      console.log('[MusicRecognitionScreen] 🔍 Starting YouTube search...');
      console.log('[MusicRecognitionScreen] 🔍 Search query:', `${title} ${artist}`.trim());
      setLoadingYoutube(true);
      setYoutubeResults([]); // 이전 결과 초기화
      
      const searchQuery = `${title} ${artist}`.trim();
      const results = await searchVideos(searchQuery, 10);
      
      console.log('[MusicRecognitionScreen] ✅ YouTube search completed');
      console.log('[MusicRecognitionScreen] 📝 Results count:', results.length);
      setYoutubeResults(results);
      if (foundSong && results[0]) {
        foundSong.then((id) => id && setFoundSongVideo(id, results[0])).catch(() => {});
      }
      
      if (results.length === 0) {
        console.warn('[MusicRecognitionScreen] ⚠️ No YouTube results found');
      }
    } catch (error) {
      console.error('[MusicRecognitionScreen] ❌ Error searching YouTube:', error);
        Alert.alert(t.error, t.youtubeSearchError || t.musicRecognitionSearchingYouTube);
      setYoutubeResults([]);
    } finally {
      setLoadingYoutube(false);
    }
  };

  // 즐겨찾기 목록 로드
  useEffect(() => {
    const loadFavorites = async () => {
      try {
        const favs = await getFavorites();
        const favoriteIds = new Set(favs.map(fav => fav.id || fav.video_id));
        setFavorites(favoriteIds);
      } catch (error) {
        console.error('[MusicRecognitionScreen] Error loading favorites:', error);
      }
    };
    loadFavorites();
    // 다른 화면에서 찜을 바꾸고 돌아와도 별표가 맞게
    return navigation.addListener('focus', loadFavorites);
  }, [navigation]);

  // 고른 앱에서 찾은 노래 듣기
  const handlePlaySong = async () => {
    try {
      await listenTo(foundSong);
    } catch (error) {
      console.error('[MusicRecognitionScreen] Error playing song:', error);
      Alert.alert(t.error || '오류', t.cannotOpenVideo);
    }
  };

  // 「다른 영상」은 그 영상을 고른 것이라 늘 유튜브로 연다
  const handleOpenVideo = async (item) => {
    noteUse('listen');
    try {
      const videoUrl = `https://www.youtube.com/watch?v=${item.id}`;
      console.log('[MusicRecognitionScreen] Opening video URL:', videoUrl);
      
      const canOpen = await Linking.canOpenURL(videoUrl);
      if (canOpen) {
        await Linking.openURL(videoUrl);
      } else {
        Alert.alert(t.error || '오류', t.cannotOpenVideo);
      }
    } catch (error) {
      console.error('[MusicRecognitionScreen] Error opening video:', error);
      Alert.alert(t.error || '오류', t.cannotOpenVideo);
    }
  };

  // 즐겨찾기 추가/제거
  const handleAddFavorite = async (item) => {
    try {
      const isFav = favorites.has(item.id);
      if (isFav) {
        // 즐겨찾기 제거
        await removeFavorite(item.id);
        setFavorites(prev => {
          const newSet = new Set(prev);
          newSet.delete(item.id);
          return newSet;
        });
        console.log('[MusicRecognitionScreen] Favorite removed:', item.id);
      } else {
        // 즐겨찾기 추가
        const saved = await addFavoriteWithGroup({
          id: item.id,
          title: item.title,
          url: `https://www.youtube.com/watch?v=${item.id}`,
          thumbnail: item.thumbnail,
          author: item.author,
          authorUrl: item.authorUrl || '',
        });
        if (!saved) return;
        setFavorites(prev => new Set(prev).add(item.id));
        console.log('[MusicRecognitionScreen] Favorite added:', item.id);
      }
    } catch (error) {
      console.error('[MusicRecognitionScreen] Error toggling favorite:', error);
      Alert.alert(t.error || '오류', t.favoriteSaveError);
    }
  };

  // 자세히 보기: 저장할 수 있는 '저장' 탭으로 보낸다
  const handleViewDetails = (item) => {
    navigation.navigate('Search', {
      url: `https://www.youtube.com/watch?v=${item.id}`,
      timestamp: Date.now(),
      forceUpdate: true,
    });
  };

  // 찾은 노래를 지우고 처음 화면으로
  const clearResult = () => {
    setRecognitionResult(null);
    setYoutubeResults([]);
    setRecognitionError(null);
  };

  // 듣는 중에 직접 중지
  const handleStopPress = () => {
    countUse('find-stop');
    stopRecognition();
  };

  const findAgain = () => {
    clearResult();
    startRecognition();
  };

  // 홈 화면의 「이 노래 뭐지?」 위젯으로 열렸으면 바로 듣기 시작한다
  const findAt = route.params?.findAt;
  useEffect(() => {
    if (findAt && !isRecognizing) findAgain();
  }, [findAt]);

  const mainVideo = youtubeResults[0];
  const foundSong = { title: recognitionResult?.title, artist: recognitionResult?.artist, videoId: mainVideo?.id };
  const showResult = !!recognitionResult && !isRecognizing;

  // 화면이 바뀌면(처음·듣는 중·결과) 맨 위부터 보여준다
  const scrollRef = useRef(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [showResult, isRecognizing]);

  // 렌더링 시 recognitionResult 확인 (디버깅용)
  if (recognitionResult) {
    console.log('[MusicRecognitionScreen] 🎨 RENDERING - recognitionResult:', recognitionResult);
    console.log('[MusicRecognitionScreen] 🎨 RENDERING - will show result: true');
  }

  return (
    <Screen>
      {showResult ? (
        <AppHeader title={(t.musicRecognitionRecognizedSong || '').replace(/^🎵\s*/, '')} onBack={clearResult}>
          <TouchableOpacity style={styles.againButton} onPress={findAgain} disabled={loadingYoutube} accessibilityRole="button">
            <Text style={styles.againText}>{t.findAgain}</Text>
          </TouchableOpacity>
        </AppHeader>
      ) : (
        <AppHeader title={t.appTitle} onLogoPress={() => navigation.navigate('MusicRecognition')}>
          <IconButton icon="settings-outline" size={23} label={t.settingsTitle} onPress={() => navigation.navigate('Settings')} />
        </AppHeader>
      )}

      <ScrollView ref={scrollRef} style={styles.content} contentContainerStyle={styles.contentContainer} showsVerticalScrollIndicator={true}>
        {!showResult && !isRecognizing && <NoticeBand />}
        {/* 큰 원: 누르면 듣기 시작, 듣는 중에 누르면 중지 */}
        {!showResult && (
          <View style={styles.recognitionArea}>
            <View style={styles.ringRow}>
              <SoundBars />
              <View style={styles.ringBox}>
                {circleAnims.map(({ scale, opacity }, i) => (
                  <Animated.View key={i} pointerEvents="none" style={[styles.pulseCircle, { transform: [{ scale }], opacity }]} />
                ))}
                <TouchableOpacity
                  onPress={isRecognizing ? handleStopPress : startRecognition}
                  disabled={loadingYoutube}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                  accessibilityLabel={isRecognizing ? t.stopListening : t.findSongTitle}
                >
                  <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
                    <GlowRing size={RING}>
                      {isRecognizing ? (
                        <Text style={styles.seconds}>{listenSeconds}</Text>
                      ) : (
                        <Ionicons name="mic-outline" size={82} color="#fff" />
                      )}
                    </GlowRing>
                  </Animated.View>
                </TouchableOpacity>
              </View>
              <SoundBars flip />
            </View>

            <Text style={styles.recognitionText}>{isRecognizing ? t.musicRecognitionListening : t.findSongTitle}</Text>
            <Text style={styles.recognitionHint}>{isRecognizing ? t.musicRecognitionListeningHint : t.findSongHint}</Text>

            {isRecognizing ? (
              <PillButton title={t.stopListening} onPress={handleStopPress} style={styles.stopButton} />
            ) : !recognitionError && (
              <>
              <PillButton small icon="list" title={t.foundSongs} style={styles.foundButton} onPress={() => navigation.navigate('FoundSongs')} />
              <TouchableOpacity
                style={styles.permissionButton}
                onPress={async () => {
                  console.log('[MusicRecognitionScreen] 🔍 Manual permission check requested');
                  const hasPermission = await requestMicrophonePermission();
                  if (hasPermission) {
                    Alert.alert(t.notice, t.musicRecognitionPermissionGranted);
                  } else {
                    Alert.alert(
                      t.notice,
                      t.musicRecognitionPermissionRequired,
                      [
                        { text: t.cancel, style: 'cancel' },
                        { 
                          text: t.openSettings, 
                          onPress: () => Linking.openSettings()
                        },
                      ]
                    );
                  }
                }}
              >
                <Text style={styles.permissionButtonText}>
                  {(t.musicRecognitionCheckPermission || '').replace(/^🔍\s*/, '')}
                </Text>
              </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {/* 찾은 노래 (글 복사 가능) */}
        {showResult && (
          <View style={styles.resultArea}>
            {mainVideo?.thumbnail ? (
              <View style={styles.cover}>
                <Image source={{ uri: mainVideo.thumbnail }} style={styles.coverImage} resizeMode="cover" />
              </View>
            ) : (
              <View style={[styles.cover, styles.coverEmpty]}>
                <Ionicons name="musical-notes" size={64} color={C.accent} />
              </View>
            )}
            {recognitionResult.similar && <Text style={styles.similar}>{t.similarSong}</Text>}
            <Text style={styles.songTitle} selectable>
              {recognitionResult.title || t.musicRecognitionNoTitle}
            </Text>
            <Text style={styles.songArtist} selectable>
              {recognitionResult.artist || t.musicRecognitionNoArtist}
            </Text>
            {recognitionResult.album ? (
              <Text style={styles.songAlbum} selectable>
                {recognitionResult.album}
              </Text>
            ) : null}

            {mainVideo && (
              <View style={styles.actions}>
                <PillButton primary icon="play" title={t.play} style={styles.flex1} onPress={handlePlaySong} />
                <PillButton icon="open-outline" title={t.viewDetails || '자세히'} style={styles.flex1} onPress={() => handleViewDetails(mainVideo)} />
                <IconButton
                  icon={favorites.has(mainVideo.id) ? 'star' : 'star-outline'}
                  size={22}
                  color={favorites.has(mainVideo.id) ? C.accent : C.text}
                  label={t.addToFavorites || '찜하기'}
                  style={styles.starButton}
                  onPress={() => handleAddFavorite(mainVideo)}
                />
              </View>
            )}
            {!loadingYoutube && <SongActions song={foundSong} style={styles.songActions} />}
            {/* 인식된 곡 아래 네이티브 광고 */}
            <AdBanner style={{ marginTop: 16, paddingHorizontal: 0 }} />
          </View>
        )}

        {loadingYoutube && (
          <View style={styles.loadingArea}>
            <ActivityIndicator size="large" color={C.accent} />
            <Text style={styles.loadingText}>{t.musicRecognitionSearchingYouTube}</Text>
          </View>
        )}

        {showResult && youtubeResults.length > 1 && (
          <View style={styles.others}>
            <Text style={styles.othersTitle}>{t.otherVideos}</Text>
            {youtubeResults.slice(1).map((item, index) => (
              <React.Fragment key={item.id}>
                <TouchableOpacity style={styles.row} onPress={() => handleViewDetails(item)} activeOpacity={0.7}>
                  {item.thumbnail ? (
                    <Image source={{ uri: item.thumbnail }} style={styles.thumb} resizeMode="cover" />
                  ) : (
                    <View style={styles.thumb} />
                  )}
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle} numberOfLines={2}>{item.title}</Text>
                    <Text style={styles.rowAuthor} numberOfLines={1}>{item.author}</Text>
                  </View>
                  <IconButton icon="play" size={20} color={C.accent} label={t.play} onPress={() => handleOpenVideo(item)} />
                  <IconButton
                    icon={favorites.has(item.id) ? 'star' : 'star-outline'}
                    size={21}
                    color={favorites.has(item.id) ? C.accent : C.sub}
                    label={t.addToFavorites || '찜하기'}
                    onPress={() => handleAddFavorite(item)}
                  />
                </TouchableOpacity>
                {/* 콘솔에서 정한 개수마다 쿠팡 광고 삽입 */}
                {(index + 1) % adEvery === 0 && (
                  <AdBanner style={{ marginTop: 12, marginBottom: 12, paddingHorizontal: 0 }} />
                )}
              </React.Fragment>
            ))}
          </View>
        )}

        {/* 노래는 찾았지만 영상이 없을 때 */}
        {showResult && !loadingYoutube && youtubeResults.length === 0 && (
          <View style={styles.loadingArea}>
            <Text style={styles.loadingText}>
              {t.musicRecognitionNoYouTubeResults}
            </Text>
          </View>
        )}

        {/* 인식 실패 메시지 표시 (Alert 대신 화면에 표시) */}
        {recognitionError && (
          <View style={styles.errorArea}>
            <View style={styles.errorCard}>
              <Ionicons name="alert-circle" size={24} color={C.danger} style={styles.errorIcon} />
              <View style={styles.errorContent}>
                <Text style={styles.errorTitle}>{t.notice || '알림'}</Text>
                <Text style={styles.errorMessage}>{recognitionError}</Text>
              </View>
            </View>
            <PillButton small title={t.ok || '확인'} style={styles.errorCloseButton} onPress={clearResult} />
          </View>
        )}

      </ScrollView>
    </Screen>
  );
}


const RING = 248; // 큰 원 지름

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  content: { flex: 1 },
  contentContainer: { paddingHorizontal: 20, paddingBottom: 24 },
  againButton: { height: 44, paddingHorizontal: 10, justifyContent: 'center' },
  againText: { fontSize: 14, fontWeight: '600', color: C.accent },
  recognitionArea: { alignItems: 'center', paddingTop: 36 },
  ringRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', marginHorizontal: -20 }, // 좁은 폰에서도 원이 가운데에 오게 물결이 남는 폭을 나눠 씀
  ringBox: { width: RING, height: RING, marginHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  pulseCircle: { position: 'absolute', width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2, borderColor: C.accent },
  seconds: { fontSize: 76, fontWeight: '700', color: '#fff', fontVariant: ['tabular-nums'] },
  recognitionText: { marginTop: 40, fontSize: 24, fontWeight: '700', color: C.text, textAlign: 'center' },
  recognitionHint: { marginTop: 6, fontSize: 15, lineHeight: 22, color: C.sub, textAlign: 'center' },
  foundButton: { alignSelf: 'center', minWidth: 200, marginTop: 20 },
  permissionButton: { height: 44, marginTop: 16, paddingHorizontal: 18, justifyContent: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 22, backgroundColor: C.card },
  permissionButtonText: { fontSize: 14, fontWeight: '600', color: C.accent },
  stopButton: { alignSelf: 'stretch', marginTop: 28 },
  resultArea: { alignItems: 'center', paddingTop: 18 },
  cover: { width: 188, height: 188, borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.cardAlt, overflow: 'hidden' },
  coverImage: { position: 'absolute', left: '-17%', top: '-17%', width: '134%', height: '134%' }, // 유튜브 그림 위아래 검은 띠를 잘라낸다
  coverEmpty: { alignItems: 'center', justifyContent: 'center' },
  similar: { marginTop: 16, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, fontSize: 13, color: C.accent, textAlign: 'center', overflow: 'hidden' },
  songTitle: { marginTop: 18, fontSize: 25, lineHeight: 32, fontWeight: '700', color: C.text, textAlign: 'center' },
  songArtist: { marginTop: 4, fontSize: 16, color: C.text, textAlign: 'center' },
  songAlbum: { marginTop: 3, fontSize: 14, color: C.sub, textAlign: 'center' },
  actions: { flexDirection: 'row', alignSelf: 'stretch', gap: 8, marginTop: 20 },
  songActions: { marginTop: 10 },
  starButton: { width: 52, height: 52, borderWidth: 1, borderColor: C.line, borderRadius: 26, backgroundColor: C.card },
  loadingArea: { alignItems: 'center', marginTop: 24 },
  loadingText: { marginTop: 12, fontSize: 14, color: C.sub, textAlign: 'center' },
  others: { marginTop: 24, marginHorizontal: -20 },
  othersTitle: { marginHorizontal: 20, marginBottom: 6, fontSize: 17, fontWeight: '700', color: C.text },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 76, paddingLeft: 20, paddingRight: 8 },
  thumb: { width: 92, height: 58, borderRadius: 12, backgroundColor: C.cardAlt },
  rowText: { flex: 1, minWidth: 0, paddingHorizontal: 12 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: C.text },
  rowAuthor: { fontSize: 13, color: C.sub, marginTop: 2 },
  errorArea: { marginTop: 24, alignItems: 'center' },
  errorCard: { flexDirection: 'row', alignItems: 'flex-start', width: '100%', padding: 16, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.card },
  errorIcon: { marginRight: 12 },
  errorContent: { flex: 1 },
  errorTitle: { fontSize: 16, fontWeight: '700', color: C.danger, marginBottom: 6 },
  errorMessage: { fontSize: 14, lineHeight: 21, color: C.text },
  errorCloseButton: { minWidth: 120, marginTop: 12 },
});
