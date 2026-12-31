import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  useWindowDimensions,
    Alert,
  ActivityIndicator,
  Linking,
  Switch,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../contexts/LanguageContext';
import { C } from '../theme';
import { Screen, AppHeader, PillButton } from '../components/ui';
import { translations } from '../locales/translations';
import AdBanner from '../components/AdBanner';
import ToneSheet from '../components/ToneSheet';
import { exportData, pickAndImport } from '../services/exportImportService';
import { addWidget } from '../services/player';
import { useSoundSettings } from '../services/soundSettings';
import { toneKey, useTone } from '../services/tone';
import { noteUse } from '../services/usage';

// 설정 화면 전용 언어별 fallback (translations 로드 문제 시 사용)
const SETTINGS_FALLBACK = {
  ko: { settingsTitle: '설정', error: '오류', notice: '알림', ok: '확인', cancel: '취소', exportData: '찜하기 백업', importData: '찜하기 가져오기', exportError: '내보내기에 실패했습니다.', importSuccess: '가져오기가 완료되었습니다.', importError: '가져오기에 실패했습니다.', importInvalidFile: 'YouTube Down 백업 파일이 아닙니다.', importFileHint: '백업 파일(youtube_down_backup.json)을 선택해주세요.', privacyPolicy: '개인정보처리방침', close: '닫기', privacySectionCollect: '받지 않는 정보', privacyTextCollect: '회원가입이 없으며 이름, 전화번호, 이메일을 받지 않습니다.', privacySectionSong: '노래 찾기와 녹음', privacyTextSong: '마이크는 노래 찾기를 누르고 마이크 사용을 허용했을 때만 켜집니다. 노래를 찾기 위해 녹음한 소리나 소리의 특징을 뽑은 값을 음악 인식 서비스인 Shazam(Apple)과 ACRCloud에 보냅니다. 노래 찾기를 누른 횟수와 찾은 횟수도 세지만, 어떤 노래인지나 누구인지는 함께 보내지 않습니다.', privacySectionSearch: '검색과 유튜브 주소', privacyTextSearch: '검색어와 유튜브 주소는 결과를 찾고 영상과 음악을 저장하기 위해 운영자 서버와 YouTube(Google), 검색 서비스 Serper로 전송될 수 있습니다. 자동완성은 처음에 켜져 있으며, 켜져 있는 동안 입력 중인 글자도 전송됩니다. 검색 화면에서 끌 수 있습니다. 서버에는 IP 주소, 접속 시각, 검색어 등이 기록될 수 있습니다.', privacySectionData: '폰에 저장되는 정보', privacyTextData: '저장한 영상과 음악, 찾은 노래, 찜한 노래와 그룹, 최근 검색어, 설정은 사용자의 폰에만 저장되며, 앱을 삭제하면 함께 지워집니다. 갤러리나 다른 폴더에 저장한 파일과 직접 내보낸 백업 파일은 따로 지워야 합니다.', privacySectionAds: '광고', privacyTextAds: '한국어 화면에는 쿠팡 파트너스 광고를, 다른 언어 화면에는 Google AdMob 광고를 표시합니다. 이 과정에서 쿠팡이나 Google이 광고 ID, IP 주소 등 기기 정보를 처리할 수 있습니다.', privacySectionContact: '문의', privacyTextContact: '개인정보 문의나 삭제 요청은 아래 이메일로 보내 주세요.\nappdison76@gmail.com\n운영: 소프트워크' },
  en: { settingsTitle: 'Settings', error: 'Error', notice: 'Notice', ok: 'OK', cancel: 'Cancel', exportData: 'Backup Favorites', importData: 'Import Favorites', exportError: 'Export failed.', importSuccess: 'Import completed.', importError: 'Import failed.', importInvalidFile: 'Not a valid YouTube Down backup file.', importFileHint: 'Select your backup file (youtube_down_backup.json).', privacyPolicy: 'Privacy Policy', close: 'Close', privacySectionCollect: 'What we do not ask for', privacyTextCollect: 'There is no sign-up. We do not ask for your name, phone number or email.', privacySectionSong: 'Song recognition and recording', privacyTextSong: 'The microphone turns on only when you tap to find a song and have allowed microphone access. To identify the song, the recorded sound or a fingerprint of it is sent to the music recognition services Shazam (Apple) and ACRCloud. We also count how many times the find button is used and songs are found, without the song or who you are.', privacySectionSearch: 'Search and YouTube links', privacyTextSearch: 'Search terms and YouTube links may be sent to our server, YouTube (Google) and the search service Serper to find results and save videos and music. Suggestions are on by default, and while they are on, the text you are typing is also sent. You can turn them off on the search screen. Our server may log your IP address, access time and search terms.', privacySectionData: 'Stored on your phone', privacyTextData: 'Songs you found, saved videos and music, favorites, groups, recent searches and settings are stored only on your phone and are removed when you delete the app. Files saved to your gallery or other folders and backup files you export must be deleted separately.', privacySectionAds: 'Advertising', privacyTextAds: 'The app shows Coupang Partners ads in Korean and Google AdMob ads in other languages. Coupang or Google may process device information such as your advertising ID and IP address.', privacySectionContact: 'Contact', privacyTextContact: 'For privacy questions or deletion requests, please email us.\nappdison76@gmail.com\nOperated by Softwork' },
  ja: { settingsTitle: '設定', error: 'エラー', notice: '通知', ok: 'OK', cancel: 'キャンセル', exportData: 'お気に入りをバックアップ', importData: 'お気に入りをインポート', exportError: 'エクスポートに失敗しました。', importSuccess: 'インポートが完了しました。', importError: 'インポートに失敗しました。', importInvalidFile: 'YouTube Downのバックアップファイルではありません。', importFileHint: 'バックアップファイル(youtube_down_backup.json)を選択してください。', privacyPolicy: 'プライバシーポリシー', close: '閉じる', privacySectionCollect: '受け取らない情報', privacyTextCollect: '会員登録はなく、名前、電話番号、メールアドレスは受け取りません。', privacySectionSong: '曲の検索と録音', privacyTextSong: 'マイクは、曲を探すボタンを押し、マイクの使用を許可したときだけオンになります。曲を特定するため、録音した音、または音の特徴を表すデータを音楽認識サービスのShazam(Apple)とACRCloudに送信します。曲を探した回数と見つかった回数も数えますが、曲名や利用者を特定する情報は送りません。', privacySectionSearch: '検索とYouTubeのリンク', privacyTextSearch: '検索語とYouTubeのリンクは、結果を探し、動画や音楽を保存するために運営者のサーバー、YouTube(Google)、検索サービスSerperに送信されることがあります。検索候補は初期設定でオンになっており、オンの間は入力中の文字も送信されます。検索画面でオフにできます。サーバーにはIPアドレス、アクセス日時、検索語などが記録されることがあります。', privacySectionData: 'スマホに保存される情報', privacyTextData: '保存した動画と音楽、見つけた曲、お気に入り、グループ、最近の検索語、設定はお使いのスマホにのみ保存され、アプリを削除すると一緒に消えます。ギャラリーや他のフォルダに保存したファイルと、書き出したバックアップファイルは別途削除してください。', privacySectionAds: '広告', privacyTextAds: '韓国語の画面ではCoupang Partners、その他の言語ではGoogle AdMobの広告を表示します。その際、CoupangまたはGoogleが広告IDやIPアドレスなどの端末情報を処理することがあります。', privacySectionContact: 'お問い合わせ', privacyTextContact: '個人情報に関するお問い合わせや削除のご依頼は、下記のメールへお送りください。\nappdison76@gmail.com\n運営: Softwork' },
  zh: { settingsTitle: '设置', error: '错误', notice: '通知', ok: '确定', cancel: '取消', exportData: '收藏备份', importData: '收藏导入', exportError: '导出失败。', importSuccess: '导入完成。', importError: '导入失败。', importInvalidFile: '不是有效的 YouTube Down 备份文件。', importFileHint: '请选择备份文件(youtube_down_backup.json)。', privacyPolicy: '隐私政策', close: '关闭', privacySectionCollect: '我们不收集的信息', privacyTextCollect: '无需注册，也不会索取您的姓名、电话号码或电子邮箱。', privacySectionSong: '识别歌曲与录音', privacyTextSong: '只有在您点击查找歌曲并允许使用麦克风时，麦克风才会开启。为了识别歌曲，录制的声音或其特征数据会发送给音乐识别服务 Shazam(Apple) 和 ACRCloud。我们也会统计查找和找到歌曲的次数，但不会发送歌曲名称或您的身份信息。', privacySectionSearch: '搜索与 YouTube 链接', privacyTextSearch: '为了查找结果并保存视频和音乐，搜索词和 YouTube 链接可能会发送到运营者服务器、YouTube(Google) 和搜索服务 Serper。搜索建议默认开启，开启期间正在输入的文字也会发送。您可以在搜索页面关闭。服务器可能会记录 IP 地址、访问时间和搜索词等。', privacySectionData: '保存在手机中的信息', privacyTextData: '保存的视频和音乐、找到的歌曲、收藏、分组、最近搜索词和设置仅保存在您的手机中，删除应用时会一并删除。保存到相册或其他文件夹的文件以及您导出的备份文件需要另行删除。', privacySectionAds: '广告', privacyTextAds: '本应用在韩语界面显示 Coupang Partners 广告，在其他语言界面显示 Google AdMob 广告。Coupang 或 Google 可能会处理广告 ID、IP 地址等设备信息。', privacySectionContact: '联系', privacyTextContact: '如有隐私方面的问题或删除请求，请发送邮件至：\nappdison76@gmail.com\n运营: Softwork' },
};

function getT(currentLanguage) {
  const lang = currentLanguage && SETTINGS_FALLBACK[currentLanguage] ? currentLanguage : 'ko';
  const fromTranslations = translations[currentLanguage] || translations.ko || {};
  const fallback = SETTINGS_FALLBACK[lang] || SETTINGS_FALLBACK.ko;
  return new Proxy(fallback, {
    get(_, key) {
      const v = fromTranslations[key];
      if (v != null && String(v).trim() !== '' && !String(v).startsWith('?')) return v;
      return fallback[key];
    },
  });
}

export default function SettingsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { currentLanguage } = useLanguage();
  const t = getT(currentLanguage);
  const [isPrivacyModalVisible, setIsPrivacyModalVisible] = useState(false);
  const [exportImportLoading, setExportImportLoading] = useState(false);
  const { height: windowHeight } = useWindowDimensions();

  const handleExport = async () => {
    setExportImportLoading(true);
    try {
      const result = await exportData();
      if (result.success) noteUse('backup');
      // shareAsync는 공유창을 뒤로가기로 닫아도 resolve하므로, 성공 알림은 띄우지 않음
      if (!result.success && result.error) {
        Alert.alert(t.error ?? '오류', result.error);
      }
    } catch (err) {
      Alert.alert(t.error ?? '오류', (t.exportError ?? '내보내기에 실패했습니다.') + (err?.message ? '\n' + err.message : ''));
    } finally {
      setExportImportLoading(false);
    }
  };

  const handleImport = async () => {
    Alert.alert(
      t.importData ?? '데이터 가져오기',
      t.importFileHint ?? '백업 파일(youtube_down_backup.json)을 선택해주세요.',
      [
        { text: t.cancel ?? '취소', style: 'cancel' },
        {
          text: t.ok ?? '확인',
          onPress: async () => {
            setExportImportLoading(true);
            try {
              const result = await pickAndImport();
              if (result.canceled) return;
              if (result.success && result.counts) {
                const { pins, favorites } = result.counts;
                const msg = (t.importSuccess ?? '가져오기가 완료되었습니다.').replace('{pins}', pins).replace('{favorites}', favorites);
                Alert.alert(t.notice ?? '알림', msg);
              } else {
                Alert.alert(t.notice ?? '알림', t.importSuccess ?? '가져오기가 완료되었습니다.');
              }
            } catch (err) {
              const msg = err?.message?.includes('YouTube Down') ? (t.importInvalidFile ?? 'YouTube Down 백업 파일이 아닙니다.') : ((t.importError ?? '가져오기에 실패했습니다.') + (err?.message ? '\n' + err.message : ''));
              Alert.alert(t.error ?? '오류', msg);
            } finally {
              setExportImportLoading(false);
            }
          },
        },
      ]
    );
  };

  const tone = useTone().name;
  const [showTone, setShowTone] = useState(false);
  const [sound, changeSound] = useSoundSettings();
  const switchSound = async (key, on) => {
    try {
      if (!(await changeSound(key, on))) {
        Alert.alert(t.notice, t.nearbyDenied, [{ text: t.cancel, style: 'cancel' }, { text: t.settingsTitle, onPress: () => Linking.openSettings() }]);
      }
    } catch (error) {
      console.error('[SettingsScreen] sound', error);
      Alert.alert(t.error, t.unknownError);
    }
  };

  const placeWidget = async (find) => {
    const asked = await addWidget(find).catch(() => false);
    if (!asked) Alert.alert(t.notice, t.widgetByHand);
  };

  return (
    <Screen>
      <AppHeader title={t.settingsTitle ?? '설정'} onBack={() => navigation?.goBack()} />
      <ScrollView style={styles.content}>
        {[[true, 'mic-outline', t.widgetFind], [false, 'headset-outline', t.widgetPlay]].map(([find, icon, label]) => (
          <TouchableOpacity key={icon} style={styles.menuRow} onPress={() => placeWidget(find)} activeOpacity={0.7} accessibilityRole="button">
            <Ionicons name={icon} size={22} color={C.accent} />
            <Text style={styles.menuLabel}>{label}</Text>
            <Ionicons name="add" size={20} color={C.sub} />
          </TouchableOpacity>
        ))}
        <Text style={styles.section}>{t.soundTitle}</Text>
        <TouchableOpacity style={styles.menuRow} onPress={() => setShowTone(true)} activeOpacity={0.7} accessibilityRole="button">
          <Ionicons name="options-outline" size={22} color={C.accent} />
          <Text style={styles.menuLabel}>{t.tone}</Text>
          <Text style={styles.menuValue}>{t[toneKey(tone)]}</Text>
        </TouchableOpacity>
        {sound ? (
          <>
            <Text style={styles.section}>{t.earphoneTitle}</Text>
            <View style={styles.group}>
              {['stopOnUnplug', 'playOnEarphone', 'playOnCar'].map((key, i) => (
                <View key={key} style={[styles.switchRow, i > 0 && styles.switchLine]}>
                  <View style={styles.switchText}>
                    <Text style={styles.switchTitle}>{t[key]}</Text>
                    <Text style={styles.switchHint}>{t[`${key}Hint`]}</Text>
                  </View>
                  <Switch
                    value={sound[key]}
                    onValueChange={(on) => switchSound(key, on)}
                    trackColor={{ false: C.line, true: C.fill }}
                    thumbColor="#fff"
                    accessibilityLabel={t[key]}
                  />
                </View>
              ))}
            </View>
          </>
        ) : null}
        <TouchableOpacity
          style={styles.menuRow}
          onPress={handleExport}
          disabled={exportImportLoading}
          activeOpacity={0.7}
        >
          <Ionicons name="cloud-upload-outline" size={22} color={C.accent} />
          <Text style={styles.menuLabel}>{t.exportData ?? '데이터 내보내기'}</Text>
          {exportImportLoading ? <ActivityIndicator size="small" color={C.sub} /> : <Ionicons name="chevron-forward" size={20} color={C.sub} />}
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.menuRow}
          onPress={handleImport}
          disabled={exportImportLoading}
          activeOpacity={0.7}
        >
          <Ionicons name="download-outline" size={22} color={C.accent} />
          <Text style={styles.menuLabel}>{t.importData ?? '데이터 가져오기'}</Text>
          <Ionicons name="chevron-forward" size={20} color={C.sub} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.menuRow}
          onPress={() => setIsPrivacyModalVisible(true)}
          activeOpacity={0.7}
        >
          <Ionicons name="document-text-outline" size={22} color={C.accent} />
          <Text style={styles.menuLabel}>{t.privacyPolicy ?? '개인정보처리방침'}</Text>
          <Ionicons name="chevron-forward" size={20} color={C.sub} />
        </TouchableOpacity>
      </ScrollView>
      <View
        style={[
          styles.bottomNativeAdWrap,
          { paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        <AdBanner style={{ marginTop: 8, paddingHorizontal: 0 }} />
      </View>

      <ToneSheet visible={showTone} onClose={() => setShowTone(false)} onOwn={() => navigation.navigate('Tone')} t={t} />

      {/* 개인정보처리방침 Modal */}
      <Modal
        visible={isPrivacyModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsPrivacyModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { height: windowHeight * 0.58 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t.privacyPolicy ?? '개인정보처리방침'}</Text>
            </View>
            <ScrollView
              style={styles.modalContent}
              contentContainerStyle={styles.modalContentContainer}
              showsVerticalScrollIndicator
            >
              <View style={styles.privacySection}>
                <Text style={styles.privacySectionTitle}>{t.privacySectionCollect}</Text>
                <Text style={styles.privacyText}>{t.privacyTextCollect}</Text>
              </View>
              <View style={styles.privacySection}>
                <Text style={styles.privacySectionTitle}>{t.privacySectionSong}</Text>
                <Text style={styles.privacyText}>{t.privacyTextSong}</Text>
              </View>
              <View style={styles.privacySection}>
                <Text style={styles.privacySectionTitle}>{t.privacySectionSearch}</Text>
                <Text style={styles.privacyText}>{t.privacyTextSearch}</Text>
              </View>
              <View style={styles.privacySection}>
                <Text style={styles.privacySectionTitle}>{t.privacySectionData}</Text>
                <Text style={styles.privacyText}>{t.privacyTextData}</Text>
              </View>
              <View style={styles.privacySection}>
                <Text style={styles.privacySectionTitle}>{t.privacySectionAds}</Text>
                <Text style={styles.privacyText}>{t.privacyTextAds}</Text>
              </View>
              <View style={styles.privacySection}>
                <Text style={styles.privacySectionTitle}>{t.privacySectionContact}</Text>
                <Text style={styles.privacyText}>{t.privacyTextContact}</Text>
              </View>
            </ScrollView>
            <PillButton primary title={t.close ?? '닫기'} style={styles.modalCloseButton} onPress={() => setIsPrivacyModalVisible(false)} />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingTop: 8 },
  menuRow: { flexDirection: 'row', alignItems: 'center', minHeight: 60, marginHorizontal: 20, marginBottom: 10, paddingHorizontal: 16, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.card },
  section: { marginTop: 8, marginBottom: 10, marginHorizontal: 24, fontSize: 14, color: C.sub },
  menuValue: { fontSize: 15, fontWeight: '600', color: C.accent },
  group: { marginHorizontal: 20, marginBottom: 20, borderWidth: 1, borderColor: C.line, borderRadius: 16, backgroundColor: C.card },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  switchLine: { borderTopWidth: 1, borderTopColor: C.line },
  switchText: { flex: 1 },
  switchTitle: { fontSize: 16, color: C.text },
  switchHint: { marginTop: 3, fontSize: 13, color: C.sub },
  menuLabel: { flex: 1, marginLeft: 12, fontSize: 16, color: C.text },
  bottomNativeAdWrap: { alignSelf: 'stretch', paddingHorizontal: 20 },
  // 개인정보처리방침 창
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 500, minHeight: 320, borderWidth: 1, borderColor: C.line, borderRadius: 20, backgroundColor: C.cardAlt },
  modalHeader: { padding: 20, borderBottomWidth: 1, borderBottomColor: C.line },
  modalTitle: { fontSize: 19, fontWeight: '700', color: C.text, textAlign: 'center' },
  modalContent: { flex: 1, minHeight: 180 },
  modalContentContainer: { padding: 20, paddingBottom: 28 },
  privacySection: { marginBottom: 24 },
  privacySectionTitle: { fontSize: 16, fontWeight: '600', color: C.accent, marginBottom: 8 },
  privacyText: { fontSize: 14, lineHeight: 22, color: C.text },
  modalCloseButton: { margin: 20, marginTop: 12 },
});
