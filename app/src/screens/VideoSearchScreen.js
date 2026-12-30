import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  Image,
  Alert,
  Keyboard,
  Platform,
  ActivityIndicator,
  InteractionManager,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { searchVideos, getAutocomplete } from '../services/downloadService';
import { removeFavorite, isFavorite, initDatabase } from '../services/database';
import { noteUse } from '../services/usage';
import AdBanner from '../components/AdBanner';
import { C } from '../theme';
import { Screen, AppHeader, IconButton, PillButton } from '../components/ui';
import { useLanguage } from '../contexts/LanguageContext';
import { addFavoriteWithGroup } from '../components/FavoriteGroupSheet';
import { translations } from '../locales/translations';

// 검색 이력 저장 키
const SEARCH_HISTORY_KEY = 'video_search_history';
const AUTCOMPLETE_ENABLED_KEY = 'video_autocomplete_enabled';
const MAX_HISTORY = 1000; // 최대 1000개 저장

export default function VideoSearchScreen({ navigation, route }) {
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage];
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [favorites, setFavorites] = useState(new Set()); // 즐겨찾기 ID Set
  const [suggestions, setSuggestions] = useState([]); // 자동완성 제안 목록
  const [showSuggestions, setShowSuggestions] = useState(false); // 자동완성 표시 여부
  const searchedQueryRef = useRef(''); // 방금 검색한 말 (검색 뒤 추천 목록이 다시 열리지 않게)
  const [searchHistory, setSearchHistory] = useState([]); // 로컬 검색 이력
  const [autocompleteEnabled, setAutocompleteEnabled] = useState(true); // 자동완성 활성화 여부
  const autocompleteTimerRef = useRef(null); // 디바운싱 타이머

  // 데이터베이스 초기화 및 검색 이력 로드
  useEffect(() => {
    initDatabase().catch(error => {
      console.error('[VideoSearchScreen] Failed to initialize database', error);
    });
    
    // 검색 이력 로드
    loadSearchHistory();
    
    // 자동완성 설정 로드
    loadAutocompleteSetting();
  }, []);

  // 검색 이력 로드
  const loadSearchHistory = useCallback(async () => {
    try {
      const historyJson = await AsyncStorage.getItem(SEARCH_HISTORY_KEY);
      if (historyJson) {
        const history = JSON.parse(historyJson);
        setSearchHistory(Array.isArray(history) ? history : []);
      }
    } catch (error) {
      console.error('[VideoSearchScreen] Error loading search history:', error);
    }
  }, []);

  // 자동완성 설정 로드
  const loadAutocompleteSetting = useCallback(async () => {
    try {
      const enabled = await AsyncStorage.getItem(AUTCOMPLETE_ENABLED_KEY);
      if (enabled !== null) {
        setAutocompleteEnabled(enabled === 'true');
      }
    } catch (error) {
      console.error('[VideoSearchScreen] Error loading autocomplete setting:', error);
    }
  }, []);

  // 자동완성 설정 저장
  const saveAutocompleteSetting = useCallback(async (enabled) => {
    try {
      await AsyncStorage.setItem(AUTCOMPLETE_ENABLED_KEY, enabled.toString());
      setAutocompleteEnabled(enabled);
    } catch (error) {
      console.error('[VideoSearchScreen] Error saving autocomplete setting:', error);
    }
  }, []);

  // 검색어 저장 (검색 실행 시 호출)
  const saveSearchQuery = useCallback(async (query) => {
    if (!query || query.trim().length === 0) return;
    
    try {
      const trimmedQuery = query.trim();
      let history = [...searchHistory];
      
      // 중복 제거 (기존 항목이 있으면 제거)
      const index = history.indexOf(trimmedQuery);
      if (index > -1) {
        history.splice(index, 1);
      }
      
      // 맨 앞에 추가
      history.unshift(trimmedQuery);
      
      // 1000개 초과 시 가장 오래된 것 제거
      if (history.length > MAX_HISTORY) {
        history = history.slice(0, MAX_HISTORY);
      }
      
      // 저장
      await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(history));
      setSearchHistory(history);
    } catch (error) {
      console.error('[VideoSearchScreen] Error saving search query:', error);
    }
  }, [searchHistory]);

  // 검색 이력에서 특정 항목 삭제
  const removeSearchHistoryItem = useCallback(async (query) => {
    try {
      const trimmedQuery = query.trim();
      let history = [...searchHistory];
      
      // 해당 항목 제거
      const index = history.indexOf(trimmedQuery);
      if (index > -1) {
        history.splice(index, 1);
        
        // 저장
        await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(history));
        setSearchHistory(history);
      }
    } catch (error) {
      console.error('[VideoSearchScreen] Error removing search history item:', error);
    }
  }, [searchHistory]);

  // 즐겨찾기 상태 확인
  const checkFavoritesStatus = useCallback(async () => {
    try {
      const favoriteIds = new Set();
      for (const item of results) {
        const isFav = await isFavorite(item.id);
        if (isFav) {
          favoriteIds.add(item.id);
        }
      }
      setFavorites(favoriteIds);
    } catch (error) {
      console.error('[VideoSearchScreen] Error checking favorites:', error);
    }
  }, [results]);

  // 검색 결과 변경 시 찜하기 상태 확인
  useEffect(() => {
    if (results.length > 0) {
      checkFavoritesStatus();
    }
  }, [results, checkFavoritesStatus]);

  // route.params에서 검색 결과 복원
  useEffect(() => {
    const savedResults = route?.params?.searchResults;
    const savedQuery = route?.params?.searchQuery;
    
    if (savedResults && Array.isArray(savedResults) && savedResults.length > 0) {
      setResults(savedResults);
      if (savedQuery) {
        setSearchQuery(savedQuery);
      }
    }
  }, [route?.params?.searchResults, route?.params?.searchQuery]);

  // 자동완성 로직 (하이브리드: 로컬 + 서버)
  useEffect(() => {
    // 자동완성이 비활성화되어 있으면 실행하지 않음
    if (!autocompleteEnabled) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    // 이전 타이머 취소
    if (autocompleteTimerRef.current) {
      clearTimeout(autocompleteTimerRef.current);
    }

    const query = searchQuery.trim();
    
    if (query !== searchedQueryRef.current) searchedQueryRef.current = '';

    if (query.length < 2 || query === searchedQueryRef.current) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    // 1. 로컬 검색 이력 즉시 표시
    const localSuggestions = searchHistory
      .filter(h => h.toLowerCase().startsWith(query.toLowerCase()))
      .slice(0, 10); // 최대 10개
    
    if (localSuggestions.length > 0) {
      setSuggestions(localSuggestions.map(s => ({ text: s, isLocal: true })));
      setShowSuggestions(true);
    } else {
      setSuggestions([]);
    }

    // 2. 서버에서 실시간 제안 가져오기 (디바운싱 300ms)
    autocompleteTimerRef.current = setTimeout(async () => {
      // 자동완성이 비활성화되어 있으면 실행하지 않음
      if (!autocompleteEnabled) {
        return;
      }

      try {
        const serverSuggestions = await getAutocomplete(query);
        
        // 로컬에 없는 제안만 추가
        const newSuggestions = serverSuggestions
          .filter(s => !searchHistory.includes(s))
          .slice(0, 10); // 최대 10개
        
        // 로컬 + 서버 합치기 (중복 제거)
        const allSuggestions = [
          ...localSuggestions.map(s => ({ text: s, isLocal: true })),
          ...newSuggestions.map(s => ({ text: s, isLocal: false }))
        ];
        
        setSuggestions(allSuggestions);
        setShowSuggestions(true);
      } catch (error) {
        console.error('[VideoSearchScreen] Error getting autocomplete:', error);
        // 에러가 나도 로컬 제안은 유지
      }
    }, 300);

    // cleanup
    return () => {
      if (autocompleteTimerRef.current) {
        clearTimeout(autocompleteTimerRef.current);
      }
    };
  }, [searchQuery, searchHistory, autocompleteEnabled]);

  // 검색 실행
  const handleSearch = useCallback(async () => {
    if (searchQuery.trim() === '') {
      Alert.alert(t.notice, t.enterSearchQuery);
      return;
    }

    noteUse('search');
    // 자동완성 숨기기
    Keyboard.dismiss();
    searchedQueryRef.current = searchQuery.trim();
    if (autocompleteTimerRef.current) clearTimeout(autocompleteTimerRef.current);
    setShowSuggestions(false);

    try {
      setLoading(true);
      const trimmedQuery = searchQuery.trim();
      
      // 검색어 저장
      await saveSearchQuery(trimmedQuery);
      
      const searchResults = await searchVideos(trimmedQuery, 20);
      
      // 검색 결과를 route.params에 저장
      navigation.setParams({
        searchQuery: trimmedQuery,
        searchResults: searchResults,
      });
      
      setResults(searchResults);
      setLoading(false);
    } catch (error) {
      console.error('[VideoSearchScreen] Search error:', error);
      
      // 제한 초과 에러 처리
      if (error.message && error.message.includes('오늘의 검색 요청 횟수')) {
        Alert.alert(
          t.searchLimitTitle,
          t.searchLimitMessage,
          [
            { text: t.cancel, style: 'cancel' },
            { 
              text: t.goToDownloadScreen, 
              onPress: () => {
                // Alert가 완전히 닫힌 후 navigation 호출
                InteractionManager.runAfterInteractions(() => {
                  try {
                    navigation.navigate('Search');
                  } catch (error) {
                    console.error('[VideoSearchScreen] Error navigating to Search:', error);
                  }
                });
              }
            }
          ]
        );
      } else {
        // 서버가 보내는 안내는 한국어라서 다른 언어에서는 번역된 문구를 보여준다
        Alert.alert(t.searchErrorTitle, (currentLanguage === 'ko' && error.message) || t.searchError);
      }
      setLoading(false);
    }
  }, [searchQuery, navigation, saveSearchQuery]);

  // 찜하기 토글
  const handleToggleFavorite = async (item) => {
    try {
      const isFav = favorites.has(item.id);
      
      if (isFav) {
        await removeFavorite(item.id);
        setFavorites(prev => {
          const newSet = new Set(prev);
          newSet.delete(item.id);
          return newSet;
        });
        console.log('[VideoSearchScreen] Favorite removed:', item.id);
      } else {
        const saved = await addFavoriteWithGroup({
          id: item.id,
          title: item.title,
          url: item.url,
          thumbnail: item.thumbnail,
          author: item.author,
          authorUrl: item.authorUrl,
        });
        if (!saved) return;
        setFavorites(prev => new Set(prev).add(item.id));
        console.log('[VideoSearchScreen] Favorite added:', item.id);
      }
    } catch (error) {
      console.error('[VideoSearchScreen] Error toggling favorite:', error);
      Alert.alert(t.error, t.bookmarkError);
    }
  };

  // 영상 열기
  const openVideo = useCallback(async (item) => {
    noteUse('listen');
    if (!item.url) {
      Alert.alert(t.error, t.videoUrlNotFound);
      return;
    }

    try {
      const videoUrl = item.url;
      console.log('[VideoSearchScreen] Opening video:', videoUrl);

      if (Platform.OS === 'android') {
        // Android: 앱으로 열기 시도
        const videoId = videoUrl.match(/[?&]v=([^&]+)/)?.[1];
        if (videoId) {
          const videoAppUrl = `vnd.youtube:${videoId}`;
          try {
            const canOpen = await Linking.canOpenURL(videoAppUrl);
            if (canOpen) {
              await Linking.openURL(videoAppUrl);
              return;
            }
          } catch (e) {
            console.log('[VideoSearchScreen] Video app not available, using web');
          }
        }
      } else if (Platform.OS === 'ios') {
        // iOS: 앱으로 열기 시도
        const videoId = videoUrl.match(/[?&]v=([^&]+)/)?.[1];
        if (videoId) {
          const videoAppUrl = `youtube://watch?v=${videoId}`;
          try {
            const canOpen = await Linking.canOpenURL(videoAppUrl);
            if (canOpen) {
              await Linking.openURL(videoAppUrl);
              return;
            }
          } catch (e) {
            console.log('[VideoSearchScreen] Video app not available, using web');
          }
        }
      }

      // 앱이 없으면 웹 브라우저로 열기
      await Linking.openURL(videoUrl);
    } catch (error) {
      console.error('[VideoSearchScreen] Error opening video:', error);
      Alert.alert(t.error, t.cannotOpenVideo);
    }
  }, []);

  // 영상 선택 (다운로드 화면으로 이동)
  const handleSelectVideo = (item) => {
    if (!item.url) {
      Alert.alert(t.error, t.videoUrlNotFound);
      return;
    }

    try {
      const videoUrl = item.url;
      console.log('[VideoSearchScreen] Navigating to Search with URL:', videoUrl);
      
      const params = {
        url: videoUrl,
        timestamp: Date.now(),
        forceUpdate: true,
        forceReload: true,
      };
      
      // Stack Navigator를 통해 Main 스크린의 Search 탭으로 navigate
      const tabNav = navigation.getParent(); // Tab Navigator
      const stackNav = tabNav?.getParent(); // Stack Navigator
      if (stackNav) {
        stackNav.navigate('Main', {
          screen: 'Search',
          params: params,
        });
      } else {
        navigation.navigate('Search', params);
      }
    } catch (error) {
      console.error('[VideoSearchScreen] Error navigating to Search:', error);
      Alert.alert(t.error, t.cannotNavigateToVideo);
    }
  };

  // 데이터 배열에 광고 삽입 (5개마다)
  const getDataWithAds = () => {
    if (results.length === 0) {
      return [];
    }
    
    const result = [];
    // 첫 번째 항목 추가
    result.push(results[0]);
    
    // 첫 번째 항목 다음에 광고 추가
    if (results.length > 0) {
      result.push({ type: 'ad', id: 'ad-bottom' });
    }
    
    // 나머지 항목들을 5개마다 광고 삽입
    for (let i = 1; i < results.length; i++) {
      result.push(results[i]);
      // 5개마다 광고 삽입 (인덱스 1, 6, 11, ... 이후)
      if ((i - 1) % 5 === 4) {
        result.push({ type: 'ad', id: `ad-${i}` });
      }
    }
    
    return result;
  };

  const renderSearchItem = ({ item }) => {
    // 광고 아이템인 경우
    if (item.type === 'ad') {
      return <AdBanner style={{ marginVertical: 10 }} />;
    }
    
    const isFav = favorites.has(item.id);
    
    return (
      <TouchableOpacity style={styles.row} onPress={() => handleSelectVideo(item)} activeOpacity={0.7}>
        {item.thumbnail ? (
          <Image source={{ uri: item.thumbnail }} style={styles.thumb} resizeMode="cover" />
        ) : (
          <View style={styles.thumb} />
        )}
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={2}>{item.title}</Text>
          {item.author ? <Text style={styles.rowAuthor} numberOfLines={1}>{item.author}</Text> : null}
        </View>
        <IconButton icon="play" size={20} color={C.accent} label={t.play} onPress={() => openVideo(item)} />
        <IconButton
          icon={isFav ? 'star' : 'star-outline'}
          size={21}
          color={isFav ? C.accent : C.sub}
          label={t.addToFavorites}
          onPress={() => handleToggleFavorite(item)}
        />
      </TouchableOpacity>
    );
  };

  return (
    <Screen>
      <AppHeader title={t.appTitle} onLogoPress={() => navigation.navigate('MusicRecognition')} />

      {/* 검색 바 */}
      <View style={styles.searchSection}>
        <View style={styles.field}>
          <Ionicons name="search" size={20} color={C.sub} />
          <TextInput
            style={styles.fieldInput}
            placeholder={t.videoSearchPlaceholder}
            placeholderTextColor={C.sub}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={handleSearch}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <IconButton
            icon={autocompleteEnabled ? 'bulb' : 'bulb-outline'}
            size={20}
            color={autocompleteEnabled ? C.accent : C.sub}
            onPress={() => saveAutocompleteSetting(!autocompleteEnabled)}
          />
          {searchQuery.length > 0 && (
            <IconButton
              icon="close"
              size={20}
              color={C.sub}
              onPress={() => {
                setSearchQuery('');
                setResults([]);
                setShowSuggestions(false);
                navigation.setParams({
                  searchQuery: '',
                  searchResults: [],
                });
              }}
            />
          )}
        </View>
        <PillButton primary title={loading ? '' : t.searchButton} onPress={handleSearch} disabled={loading} style={{ marginTop: 10 }}>
          {loading ? <ActivityIndicator size="small" color="#fff" /> : null}
        </PillButton>
      </View>

      {/* 자동완성 목록 */}
      {showSuggestions && suggestions.length > 0 && (
        <View style={styles.suggestionsContainer}>
          <FlatList
            data={suggestions}
            keyExtractor={(item, index) => `suggestion-${index}`}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.suggestionItem}
                onPress={async () => {
                  const trimmedQuery = item.text.trim();
                  setSearchQuery(trimmedQuery);
                  setShowSuggestions(false);
                  
                  // 검색어 저장 및 검색 실행
                  if (trimmedQuery) {
                    await saveSearchQuery(trimmedQuery);
                    // 검색 실행 (searchQuery state가 업데이트되기 전이므로 직접 검색)
                    try {
                      setLoading(true);
                      const searchResults = await searchVideos(trimmedQuery, 20);
                      navigation.setParams({
                        searchQuery: trimmedQuery,
                        searchResults: searchResults,
                      });
                      setResults(searchResults);
                      setLoading(false);
                    } catch (error) {
                      console.error('[VideoSearchScreen] Search error:', error);
                      if (error.message && error.message.includes('오늘의 검색 요청 횟수')) {
                        Alert.alert(
                          t.searchLimitTitle,
                          t.searchLimitMessage,
                          [
                            { text: t.cancel, style: 'cancel' },
                            { 
                              text: t.goToDownloadScreen, 
                              onPress: () => {
                                InteractionManager.runAfterInteractions(() => {
                                  try {
                                    navigation.navigate('Search');
                                  } catch (error) {
                                    console.error('[VideoSearchScreen] Error navigating to Search:', error);
                                  }
                                });
                              }
                            }
                          ]
                        );
                      } else {
                        // 서버가 보내는 안내는 한국어라서 다른 언어에서는 번역된 문구를 보여준다
        Alert.alert(t.searchErrorTitle, (currentLanguage === 'ko' && error.message) || t.searchError);
                      }
                      setLoading(false);
                    }
                  }
                }}
                activeOpacity={0.7}
              >
                <Ionicons 
                  name={item.isLocal ? "time-outline" : "search-outline"} 
                  size={18} 
                  color={item.isLocal ? C.accent : C.sub} 
                  style={styles.suggestionIcon}
                />
                <Text style={styles.suggestionText} numberOfLines={1}>
                  {item.text}
                </Text>
                {item.isLocal && (
                  <>
                    <Text style={styles.suggestionLabel}>{t.recentSearches}</Text>
                    <TouchableOpacity
                      style={styles.suggestionDeleteButton}
                      onPress={(e) => {
                        e.stopPropagation();
                        removeSearchHistoryItem(item.text);
                      }}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons name="close" size={18} color={C.sub} />
                    </TouchableOpacity>
                  </>
                )}
              </TouchableOpacity>
            )}
            nestedScrollEnabled={true}
          />
        </View>
      )}

      {loading && results.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={C.accent} />
          <Text style={styles.loadingText}>{t.searching}</Text>
        </View>
      ) : (
        <FlatList
          data={getDataWithAds()}
          renderItem={renderSearchItem}
          keyExtractor={(item, index) => item.type === 'ad' ? item.id : (item.id || `search-${index}`)}
          ListEmptyComponent={
            <View style={styles.emptyStateWrapper}>
              <View style={styles.emptyStateHeader}>
                <Ionicons name="search-outline" size={56} color={C.accent} />
                <Text style={styles.emptyText}>
                  {searchQuery ? t.noSearchResults : t.videoSearch}
                </Text>
                <Text style={styles.emptySubText}>
                  {searchQuery ? t.tryDifferentQuery : t.searchHintDescription}
                </Text>
              </View>
            </View>
          }
          contentContainerStyle={results.length === 0 ? styles.listContentEmpty : styles.listContent}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchSection: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  field: { flexDirection: 'row', alignItems: 'center', height: 54, paddingLeft: 14, paddingRight: 5, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.card },
  fieldInput: { flex: 1, fontSize: 16, color: C.text, paddingVertical: 0, paddingHorizontal: 10 },
  suggestionsContainer: { marginHorizontal: 20, marginBottom: 8, maxHeight: 240, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.cardAlt, overflow: 'hidden' },
  suggestionItem: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  suggestionIcon: { marginRight: 12 },
  suggestionText: { flex: 1, fontSize: 15, color: C.text },
  suggestionLabel: { fontSize: 12, color: C.sub, marginLeft: 8 },
  suggestionDeleteButton: { marginLeft: 8, padding: 4 },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
  loadingText: { fontSize: 16, color: C.sub, marginTop: 12 },
  /** 검색 결과 없을 때: 안내는 위쪽, 네이티브 광고는 아래쪽 */
  emptyStateWrapper: { flex: 1, width: '100%', minHeight: 320, paddingHorizontal: 20, paddingBottom: 16 },
  emptyStateHeader: { alignItems: 'center', paddingTop: 36, paddingHorizontal: 20 },
  emptyStateSpacer: { flex: 1, minHeight: 16 },
  emptyText: { fontSize: 19, fontWeight: '700', color: C.text, marginTop: 16, marginBottom: 8 },
  emptySubText: { fontSize: 14, lineHeight: 21, color: C.sub, textAlign: 'center' },
  listContent: { paddingBottom: 20 },
  listContentEmpty: { flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 76, paddingLeft: 20, paddingRight: 8 },
  thumb: { width: 92, height: 58, borderRadius: 12, backgroundColor: C.cardAlt },
  rowText: { flex: 1, minWidth: 0, paddingHorizontal: 12 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: C.text },
  rowAuthor: { fontSize: 13, color: C.sub, marginTop: 2 },
});
