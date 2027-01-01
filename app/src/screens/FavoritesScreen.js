import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  Image,
  Linking,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { 
  getFavorites, 
  removeFavorite, 
  initDatabase,
  getPins,
  assignPinToFavorite,
  removePinFromFavorite,
  deletePin,
  updatePinName,
  createPin,
  addFavoritesToPins,
} from '../services/database';
import { noteUse } from '../services/usage';
import { deleteThumbnailCacheIfUnused } from '../services/downloadService';
import AdBanner from '../components/AdBanner';
import PinManagerModal from '../components/PinManagerModal';
import PinSelectorModal from '../components/PinSelectorModal';
import BottomSheet from '../components/BottomSheet';
import GroupSheet from '../components/GroupSheet';
import PickHeader, { PickBar } from '../components/PickHeader';
import { showSaveToast } from '../components/SaveToast';
import { usePick } from '../services/pick';
import { shareSong } from '../services/shareSong';
import { songName } from '../services/songName';
import { useLanguage } from '../contexts/LanguageContext';
import { C } from '../theme';
import { Screen, AppHeader, IconButton } from '../components/ui';
import { translations } from '../locales/translations';

export default function FavoritesScreen({ navigation }) {
  const { currentLanguage } = useLanguage();
  const t = translations[currentLanguage];
  const [favorites, setFavorites] = useState([]);
  const [filteredFavorites, setFilteredFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('date-desc'); // 'date-desc' | 'date-asc' | 'title-asc' | 'title-desc' | null
  const [showFilters, setShowFilters] = useState(false); // 필터/정렬 섹션 표시 여부
  const [pinFilter, setPinFilter] = useState(null); // null: 전체, 'none': 안 묶음, pin_id: 특정 핀
  const [pins, setPins] = useState([]);
  const [showPinManager, setShowPinManager] = useState(false);
  const [showPinSelector, setShowPinSelector] = useState(false);
  const [selectedItemForPin, setSelectedItemForPin] = useState(null);
  const [selectedPinIds, setSelectedPinIds] = useState([]); // 선택된 핀 ID 목록

  const pick = usePick(filteredFavorites, 'video_id');
  const [menu, setMenu] = useState(null); // ⋮ 를 누른 찜
  const [groupAdding, setGroupAdding] = useState(false); // 고른 찜을 넣을 그룹을 묻는 중

  // 즐겨찾기 목록 로드
  const loadFavorites = useCallback(async () => {
    try {
      setLoading(true);
      const favs = await getFavorites();
      setFavorites(favs);
      console.log('[FavoritesScreen] Loaded favorites:', favs.length);
    } catch (error) {
      console.error('[FavoritesScreen] Error loading favorites:', error);
      Alert.alert(t.error, t.favoritesLoadError);
    } finally {
      setLoading(false);
    }
  }, []);

  // 핀 목록 로드
  const loadPins = useCallback(async () => {
    try {
      const pinsList = await getPins();
      setPins(pinsList);
      console.log('[FavoritesScreen] Loaded pins:', pinsList.length);
    } catch (error) {
      console.error('[FavoritesScreen] Error loading pins:', error);
    }
  }, []);

  // 데이터베이스 초기화
  useEffect(() => {
    initDatabase().then(() => {
      loadFavorites();
      loadPins();
    }).catch(error => {
      console.error('[FavoritesScreen] Failed to initialize database', error);
    });
  }, []);

  // 화면 포커스 시 즐겨찾기와 그룹 목록 새로고침
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      loadFavorites();
      loadPins(); // 다른 화면에서 찜하며 새로 만든 그룹도 바로 보이게
    });

    return unsubscribe;
  }, [navigation, loadFavorites, loadPins]);

  // 핀 목록이 변경될 때 현재 필터가 유효한지 확인
  useEffect(() => {
    if (pinFilter && pins.length > 0) {
      // 현재 필터가 존재하는 핀인지 확인
      const pinExists = pins.some(pin => pin.pin_id === pinFilter);
      if (!pinExists) {
        // 필터가 존재하지 않는 핀을 가리키면 전체로 리셋
        setPinFilter(null);
      }
    } else if (pinFilter && pins.length === 0) {
      // 핀이 모두 삭제되었으면 필터 리셋
      setPinFilter(null);
    }
  }, [pins, pinFilter]);

  // 검색/필터 및 정렬
  useEffect(() => {
    let filtered = [...favorites];
    
    // 핀 필터링
    if (pinFilter) {
      filtered = filtered.filter(fav => {
        const pinIds = fav.pin_ids || (fav.pin_id ? [fav.pin_id] : []);
        return pinIds.includes(pinFilter);
      });
    }
    // pinFilter === null이면 전체 표시
    
    // 검색 필터링
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(fav =>
        fav.title.toLowerCase().includes(query) ||
        (fav.author && fav.author.toLowerCase().includes(query))
      );
    }
    
    // 정렬
    if (sortBy) {
      if (sortBy.startsWith('date')) {
        // 날짜 정렬 (created_at 기준)
        filtered.sort((a, b) => {
          const timeA = new Date(a.created_at || 0).getTime();
          const timeB = new Date(b.created_at || 0).getTime();
          return sortBy === 'date-desc' ? timeB - timeA : timeA - timeB;
        });
      } else if (sortBy.startsWith('title')) {
        // 제목 정렬
        filtered.sort((a, b) => {
          const titleA = (a.title || '').toLowerCase();
          const titleB = (b.title || '').toLowerCase();
          const compare = titleA.localeCompare(titleB, 'ko');
          return sortBy === 'title-asc' ? compare : -compare;
        });
      }
    }
    
    // 핀 필터가 선택된 상태에서 해당 핀의 파일이 모두 제거되면 필터 리셋
    if (pinFilter && filtered.length === 0) {
      setPinFilter(null);
    }
    
    setFilteredFavorites(filtered);
  }, [searchQuery, favorites, sortBy, pinFilter]);

  // 정렬 버튼 핸들러 (3단계 토글)
  const handleDateSort = () => {
    if (sortBy === 'date-desc') {
      setSortBy('date-asc'); // 오래된순
    } else if (sortBy === 'date-asc') {
      setSortBy('date-desc'); // 최신순 (기본값)
    } else {
      setSortBy('date-desc'); // 최신순
    }
  };

  const handleTitleSort = () => {
    if (sortBy === 'title-asc') {
      setSortBy('title-desc'); // 가나다 역순
    } else if (sortBy === 'title-desc') {
      setSortBy('title-asc'); // 가나다 순
    } else {
      setSortBy('title-asc'); // 가나다 순
    }
  };

  const handleRemoveFavorite = async (item) => {
    try {
      await removeFavorite(item.video_id);
      setFavorites(prev => prev.filter(fav => fav.video_id !== item.video_id));
      console.log('[FavoritesScreen] Favorite removed:', item.video_id);
      
      // 썸네일 캐시 스마트 삭제 (다운로드 파일이 없을 때만 삭제)
      await deleteThumbnailCacheIfUnused(item.video_id);
      
      // 핀 목록 새로고침
      loadPins();
    } catch (error) {
      console.error('[FavoritesScreen] Error removing favorite:', error);
      Alert.alert(t.error, t.favoritesDeleteError);
    }
  };

  const addPickedToGroups = async (pinIds) => {
    const { items } = pick;
    try {
      await addFavoritesToPins(items.map((f) => f.video_id), pinIds);
      pick.stop();
      showSaveToast({ title: t.addedMany.replace('{n}', items.length), done: true });
    } catch (error) {
      console.error('[FavoritesScreen] Error adding to groups:', error);
      Alert.alert(t.error, t.bookmarkGroupAssignError);
    }
    await Promise.all([loadFavorites(), loadPins()]);
  };

  const shareFavorite = async ({ title, author, video_id: videoId }) => {
    try {
      await shareSong({ ...songName(title, author), videoId }, t);
    } catch (error) {
      console.error('[FavoritesScreen] Error sharing:', error);
      Alert.alert(t.error, t.unknownError);
    }
  };

  /** ⋮ 메뉴의 한 줄. 누르면 메뉴를 닫고 한다 */
  const menuItem = (icon, label, work, color = C.text) => (
    <TouchableOpacity style={styles.menuItem} onPress={() => { const item = menu; setMenu(null); work(item); }} accessibilityRole="button">
      <Ionicons name={icon} size={22} color={color} />
      <Text style={[styles.menuText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );

  const askRemovePicked = () => {
    const { items } = pick;
    Alert.alert(t.unfavoriteMany.replace('{n}', items.length), undefined, [
      { text: t.cancel, style: 'cancel' },
      {
        text: t.unfavorite,
        style: 'destructive',
        onPress: async () => {
          pick.stop();
          for (const item of items) await handleRemoveFavorite(item);
        },
      },
    ]);
  };

  // 핀 관리 핸들러
  const handlePinCreate = async (pinName) => {
    try {
      await createPin(pinName);
      await loadPins();
      Alert.alert(t.complete, t.bookmarkGroupCreated);
    } catch (error) {
      console.error('[FavoritesScreen] Error creating pin:', error);
      Alert.alert(t.error, t.bookmarkGroupCreateError);
    }
  };

  const handlePinUpdate = async (pinId, newPinName) => {
    try {
      await updatePinName(pinId, newPinName);
      await loadPins();
      await loadFavorites(); // 즐겨찾기 목록도 새로고침 (pin_name 업데이트 반영)
      Alert.alert(t.complete, t.bookmarkGroupRenamed);
    } catch (error) {
      console.error('[FavoritesScreen] Error updating pin:', error);
      Alert.alert(t.error, t.bookmarkGroupRenameError);
    }
  };

  const handlePinDelete = async (pinId) => {
    try {
      await deletePin(pinId);
      // 삭제된 핀이 현재 필터인지 확인하고 먼저 제거
      if (pinFilter === pinId) {
        setPinFilter(null);
      }
      await loadPins();
      await loadFavorites(); // 즐겨찾기 목록도 새로고침
      Alert.alert(t.complete, t.bookmarkGroupDeleted);
    } catch (error) {
      console.error('[FavoritesScreen] Error deleting pin:', error);
      Alert.alert(t.error, t.bookmarkGroupDeleteError);
    }
  };

  const handlePinToggle = (pinId, isSelected) => {
    setSelectedPinIds(prev => {
      if (isSelected) {
        return [...prev, pinId];
      } else {
        return prev.filter(id => id !== pinId);
      }
    });
  };

  const handlePinSelect = async () => {
    if (!selectedItemForPin) return;
    
    try {
      // 핀 목록을 먼저 새로고침 (새로 생성된 핀 포함)
      await loadPins();
      
      // 최신 핀 목록 가져오기
      const latestPins = await getPins();
      
      // 선택된 핀 ID로 핀 데이터 배열 생성
      const pinDataArray = selectedPinIds.map(pinId => {
        const pin = latestPins.find(p => p.pin_id === pinId);
        if (!pin) {
          console.warn('[FavoritesScreen] Pin not found in local state, ID:', pinId);
          return null;
        }
        return {
          pin_id: pin.pin_id,
          pin_name: pin.pin_name
        };
      }).filter(p => p !== null && p.pin_name && p.pin_name.trim() !== ''); // 유효한 것만 필터링
      
      if (pinDataArray.length === 0) {
        // 선택된 핀이 없으면 기존 관계만 제거
        await assignPinToFavorite(selectedItemForPin.video_id, []);
      } else {
        await assignPinToFavorite(selectedItemForPin.video_id, pinDataArray);
      }
      
      await loadFavorites();
      await loadPins();
      setSelectedItemForPin(null);
      setSelectedPinIds([]);
    } catch (error) {
      console.error('[FavoritesScreen] Error assigning pins:', error);
      Alert.alert(t.error, t.bookmarkGroupAssignError);
    }
  };

  const handlePinSelectorCreate = async (pinName) => {
    if (!selectedItemForPin) return;
    
    try {
      // 핀 생성
      const pinId = await createPin(pinName);
      
      // 선택된 핀 목록에 추가
      setSelectedPinIds(prev => [...prev, pinId]);
      
      // 핀 목록 새로고침
      await loadPins();
    } catch (error) {
      console.error('[FavoritesScreen] Error creating pin:', error);
      Alert.alert(t.error, t.bookmarkGroupCreateError);
    }
  };

  const handleOpenVideo = (item) => {
    if (!item.url) {
      Alert.alert(t.error, t.ytUrlError);
      return;
    }

    try {
      const videoUrl = item.url;
      console.log('[FavoritesScreen] Navigating to Search with URL:', videoUrl);
      
      const params = {
        url: videoUrl,
        timestamp: Date.now(),
        forceUpdate: true,
        forceReload: true, // 강제 리로드로 이전 결과 초기화
      };
      
      // Stack Navigator를 통해 Main 스크린의 Search 탭으로 navigate
      // 구조: Stack.Navigator -> Main (Tab.Navigator) -> Search
      // Tab Navigator에서 Stack Navigator에 접근하려면 getParent()를 두 번 호출
      const tabNav = navigation.getParent(); // Tab Navigator
      const stackNav = tabNav?.getParent(); // Stack Navigator
      if (stackNav) {
        // Stack Navigator를 통해 Main -> Search로 navigate
        stackNav.navigate('Main', {
          screen: 'Search',
          params: params,
        });
      } else {
        // fallback: 직접 navigate 시도 (Tab Navigator에서 직접)
        navigation.navigate('Search', params);
      }
    } catch (error) {
      console.error('[FavoritesScreen] Error navigating to Search:', error);
      Alert.alert(t.error, t.navigateError);
    }
  };

  // 검색 화면과 동일: 유튜브 앱(또는 웹)으로 재생
  const openVideo = useCallback(async (item) => {
    noteUse('listen');
    if (!item.url) {
      Alert.alert(t.error, t.videoUrlNotFound);
      return;
    }

    try {
      const videoUrl = item.url;
      console.log('[FavoritesScreen] Opening video for play:', videoUrl);

      if (Platform.OS === 'android') {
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
            console.log('[FavoritesScreen] Video app not available, using web');
          }
        }
      } else if (Platform.OS === 'ios') {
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
            console.log('[FavoritesScreen] Video app not available, using web');
          }
        }
      }

      await Linking.openURL(videoUrl);
    } catch (error) {
      console.error('[FavoritesScreen] Error opening video:', error);
      Alert.alert(t.error, t.cannotOpenVideo);
    }
  }, [t]);

  // 데이터 배열에 광고 삽입 (5개마다)
  const getDataWithAds = () => {
    const dataToUse = filteredFavorites;
    if (dataToUse.length === 0) {
      return [];
    }
    
    const result = [];
    // 첫 번째 항목 추가
    result.push(dataToUse[0]);
    
    // 첫 번째 항목 다음에 광고 추가 (하단에 표시되도록)
    if (dataToUse.length > 0) {
      result.push({ type: 'ad', id: 'ad-bottom' });
    }
    
    // 나머지 항목들을 5개마다 광고 삽입
    for (let i = 1; i < dataToUse.length; i++) {
      result.push(dataToUse[i]);
      // 5개마다 광고 삽입 (인덱스 1, 6, 11, ... 이후)
      if ((i - 1) % 5 === 4) {
        result.push({ type: 'ad', id: `ad-${i}` });
      }
    }
    
    return result;
  };

  const renderFavoriteItem = ({ item }) => {
    // 광고 아이템인 경우
    if (item.type === 'ad') {
      return <AdBanner style={{ marginVertical: 10 }} />;
    }
    
return (
      <TouchableOpacity
        style={[styles.row, pick.has(item) && styles.picked]}
        onPress={() => (pick.on ? pick.toggle(item) : handleOpenVideo(item))}
        onLongPress={() => (pick.on ? pick.toggle(item) : pick.start(item))}
        activeOpacity={0.7}
        accessibilityRole={pick.on ? 'checkbox' : 'button'}
        accessibilityState={pick.on ? { checked: pick.has(item) } : undefined}
      >
        {pick.on ? <Ionicons name={pick.has(item) ? 'checkmark-circle' : 'ellipse-outline'} size={25} color={pick.has(item) ? C.accent : C.sub} style={styles.check} /> : null}
        {item.thumbnail ? (
          <Image source={{ uri: item.thumbnail }} style={styles.thumb} resizeMode="cover" />
        ) : (
          <View style={styles.thumb} />
        )}
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={2}>{item.title}</Text>
          {item.author ? <Text style={styles.rowAuthor} numberOfLines={1}>{item.author}</Text> : null}
          {item.pin_names && item.pin_names.length > 0 ? (
            <View style={styles.pinBadges}>
              {item.pin_names.map((pinName, idx) => (
                <View key={idx} style={styles.pinBadge}>
                  <Ionicons name="bookmark-outline" size={12} color={C.accent} />
                  <Text style={styles.pinBadgeText} numberOfLines={1}>{pinName}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
        {pick.on ? null : (<>
        <IconButton icon="play" size={20} color={C.accent} style={styles.rowButton} label={t.play} onPress={() => openVideo(item)} />
        <IconButton icon="ellipsis-vertical" size={19} color={C.sub} style={styles.rowButton} label={`${item.title} ${t.more}`} onPress={() => setMenu(item)} />
        </>)}
      </TouchableOpacity>
    );
  };

  return (
    <Screen>
      {pick.on ? <PickHeader pick={pick} t={t} /> : (
        <AppHeader title={t.appTitle} onLogoPress={() => navigation.navigate('MusicRecognition')}>
          <IconButton icon="bookmark-outline" size={23} label={t.bookmarkGroupManagement} onPress={() => setShowPinManager(true)} />
        </AppHeader>
      )}

      {/* 검색바 */}
      {!loading && (
        <View style={[styles.searchSection, pick.on && styles.off]} pointerEvents={pick.on ? 'none' : 'auto'}>
          <View style={styles.field}>
            <Ionicons name="search" size={20} color={C.sub} />
            <TextInput
              style={styles.fieldInput}
              placeholder={t.searchPlaceholderFavorites || t.searchPlaceholder}
              placeholderTextColor={C.sub}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchQuery.length > 0 && (
              <IconButton icon="close" size={20} color={C.sub} onPress={() => setSearchQuery('')} />
            )}
            <IconButton
              icon={showFilters ? 'options' : 'options-outline'}
              size={20}
              color={showFilters ? C.accent : C.sub}
              onPress={() => setShowFilters(!showFilters)}
            />
          </View>
        </View>
      )}

      {/* 찜하기그룹 필터 버튼 */}
      {showFilters && !loading && (() => {
        // 실제로 파일이 있는 핀만 필터링
        const pinsWithFiles = pins.filter(pin => {
          return favorites.some(fav => {
            const pinIds = fav.pin_ids || (fav.pin_id ? [fav.pin_id] : []);
            return pinIds.includes(pin.pin_id);
          });
        });
        
        if (pinsWithFiles.length === 0) return null;
        
        return (
          <View style={[styles.chips, pick.on && styles.off]} pointerEvents={pick.on ? 'none' : 'auto'}>
            <TouchableOpacity
              style={[
                styles.chip,
                pinFilter === null && styles.chipActive
              ]}
              onPress={() => setPinFilter(null)}
            >
              <Text style={[
                styles.chipText,
                pinFilter === null && styles.chipTextActive
              ]}>
                {t.all}
              </Text>
            </TouchableOpacity>
            {pinsWithFiles.map((pin) => (
              <TouchableOpacity
                key={pin.pin_id}
                style={[
                  styles.chip,
                  pinFilter === pin.pin_id && styles.chipActive
                ]}
                onPress={() => setPinFilter(pin.pin_id)}
              >
                <Ionicons 
                  name="bookmark" 
                  size={14} 
                  color={pinFilter === pin.pin_id ? '#fff' : C.sub} 
                  style={{ marginRight: 4 }}
                />
                <Text style={[
                  styles.chipText,
                  pinFilter === pin.pin_id && styles.chipTextActive
                ]} 
                numberOfLines={1}
                ellipsizeMode="tail"
                >
                  {pin.pin_name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        );
      })()}

      {/* 정렬 버튼 */}
      {showFilters && !loading && (
        <View style={[styles.chips, pick.on && styles.off]} pointerEvents={pick.on ? 'none' : 'auto'}>
          <TouchableOpacity
            style={[
              styles.chip,
              (sortBy === 'date-desc' || sortBy === 'date-asc') && styles.chipActive
            ]}
            onPress={handleDateSort}
          >
            <Ionicons 
              name={sortBy === 'date-asc' ? 'arrow-up' : 'arrow-down'} 
              size={12} 
              color={(sortBy === 'date-desc' || sortBy === 'date-asc') ? '#fff' : C.sub} 
              style={{ marginRight: 4 }}
            />
            <Text style={[
              styles.chipText,
              (sortBy === 'date-desc' || sortBy === 'date-asc') && styles.chipTextActive
            ]}>
              {sortBy === 'date-desc' ? t.newest : sortBy === 'date-asc' ? t.oldest : t.newest}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.chip,
              (sortBy === 'title-asc' || sortBy === 'title-desc') && styles.chipActive
            ]}
            onPress={handleTitleSort}
          >
            <Ionicons 
              name={sortBy === 'title-desc' ? 'arrow-down' : 'arrow-up'} 
              size={12} 
              color={(sortBy === 'title-asc' || sortBy === 'title-desc') ? '#fff' : C.sub} 
              style={{ marginRight: 4 }}
            />
            <Text style={[
              styles.chipText,
              (sortBy === 'title-asc' || sortBy === 'title-desc') && styles.chipTextActive
            ]}>
              {t.titleSort}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <View style={styles.centerContainer}>
          <Text style={styles.loadingText}>{t.loading}</Text>
        </View>
      ) : (
        <FlatList
          data={getDataWithAds()}
          renderItem={renderFavoriteItem}
          keyExtractor={(item, index) => item.type === 'ad' ? item.id : (item.video_id || `favorite-${index}`)}
          ListEmptyComponent={
            <View style={styles.centerContainer}>
              <Ionicons name="star-outline" size={56} color={C.accent} />
              <Text style={styles.emptyText}>
                {searchQuery ? t.noResults : t.noFavorites}
              </Text>
              <Text style={styles.emptySubText}>
                {searchQuery ? t.tryDifferentQuery : t.favoriteHint}
              </Text>
            </View>
          }
          contentContainerStyle={filteredFavorites.length === 0 ? styles.listContentEmpty : styles.listContent}
        />
      )}

      {pick.on ? (
        <PickBar
          disabled={!pick.items.length}
          actions={[
            { icon: 'folder-outline', label: t.addToGroup, main: true, onPress: () => setGroupAdding(true) },
            { icon: 'close-circle-outline', label: t.unfavorite, onPress: askRemovePicked },
          ]}
        />
      ) : null}
      <BottomSheet visible={!!menu} onClose={() => setMenu(null)} closeLabel={t.close}>
        <Text style={styles.menuTitle} numberOfLines={2}>{menu?.title}</Text>
        {menuItem('share-social-outline', t.shareSongMenu, shareFavorite)}
        {menuItem('bookmark-outline', t.addToGroup, (item) => {
          setSelectedItemForPin(item);
          setSelectedPinIds(item.pin_ids || []);
          setShowPinSelector(true);
        })}
        {menuItem('checkmark-circle-outline', t.pickMany, pick.start)}
        {menuItem('close-circle-outline', t.unfavorite, handleRemoveFavorite, C.danger)}
      </BottomSheet>
      <GroupSheet
        visible={groupAdding}
        title={t.groupAsk}
        note={t.pickedCount.replace('{n}', pick.items.length)}
        groups={pins.map((p) => ({ id: p.pin_id, name: p.pin_name }))}
        newLabel={t.newGroup}
        placeholder={t.newBookmarkGroupName}
        button={t.addMany.replace('{n}', pick.items.length)}
        t={t}
        onCreate={createPin}
        onSave={addPickedToGroups}
        onClose={() => setGroupAdding(false)}
      />

      {/* 핀 관리 모달 */}
      <PinManagerModal
        visible={showPinManager}
        onClose={() => setShowPinManager(false)}
        pins={pins}
        onPinCreate={handlePinCreate}
        onPinUpdate={handlePinUpdate}
        onPinDelete={handlePinDelete}
        labelType="bookmark"
        files={favorites}
      />

      {/* 핀 선택 모달 */}
      <PinSelectorModal
        visible={showPinSelector}
        onClose={async () => {
          await handlePinSelect();
          setShowPinSelector(false);
          setSelectedItemForPin(null);
          setSelectedPinIds([]);
        }}
        pins={pins}
        currentPinIds={selectedPinIds}
        onPinSelect={handlePinToggle}
        onPinCreate={handlePinSelectorCreate}
        onPinUpdate={handlePinUpdate}
        labelType="bookmark"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchSection: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  field: { flexDirection: 'row', alignItems: 'center', height: 54, paddingLeft: 14, paddingRight: 5, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.card },
  fieldInput: { flex: 1, fontSize: 16, color: C.text, paddingVertical: 0, paddingHorizontal: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingBottom: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', height: 44, maxWidth: '100%', paddingHorizontal: 16, borderWidth: 1, borderColor: C.line, borderRadius: 22, backgroundColor: C.card },
  chipActive: { backgroundColor: C.fill, borderColor: C.fill },
  chipText: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: C.text },
  chipTextActive: { color: '#fff' },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
  loadingText: { fontSize: 16, color: C.sub },
  emptyText: { fontSize: 19, fontWeight: '700', color: C.text, marginTop: 16, marginBottom: 8 },
  emptySubText: { fontSize: 14, lineHeight: 21, color: C.sub, textAlign: 'center' },
  listContent: { paddingBottom: 20 },
  listContentEmpty: { flexGrow: 1 },
  rowButton: { width: 40 },
  menuTitle: { paddingHorizontal: 22, paddingBottom: 10, fontSize: 17, lineHeight: 23, fontWeight: '700', color: C.text },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 50, paddingHorizontal: 22 },
  menuText: { fontSize: 16 },
  pinBadges: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, marginTop: 3 },
  pinBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  pinBadgeText: { flexShrink: 1, fontSize: 12, fontWeight: '600', color: C.accent },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 76, paddingLeft: 20, paddingRight: 8 },
  picked: { backgroundColor: C.selected },
  check: { marginRight: 12 },
  off: { opacity: 0.35 },
  thumb: { width: 92, height: 58, borderRadius: 12, backgroundColor: C.cardAlt },
  rowText: { flex: 1, minWidth: 0, paddingHorizontal: 12 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: C.text },
  rowAuthor: { fontSize: 13, color: C.sub, marginTop: 2 },
});
