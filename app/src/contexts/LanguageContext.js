import React, { createContext, useState, useContext, useEffect } from 'react';
import { I18nManager } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { setTextLanguage } from '../locales/current';

const LanguageContext = createContext();

const LANGUAGE_STORAGE_KEY = '@app:language';

/** 휴대폰 언어로 처음 언어를 정한다. 지원하지 않는 언어면 영어. */
const getPhoneLanguage = () => {
  const locale =
    I18nManager.getConstants?.()?.localeIdentifier ||
    Intl.DateTimeFormat().resolvedOptions().locale ||
    '';
  const code = locale.toLowerCase().split(/[-_]/)[0];
  if (!code) return 'ko';
  return ['ko', 'ja', 'zh'].includes(code) ? code : 'en';
};

export const LanguageProvider = ({ children }) => {
  const [currentLanguage, setCurrentLanguage] = useState('ko');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadLanguage();
  }, []);

  const loadLanguage = async () => {
    try {
      const savedLanguage = await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (savedLanguage) {
        setCurrentLanguage(savedLanguage);
      } else {
        // 직접 고른 언어가 없으면 휴대폰 언어를 따른다
        setCurrentLanguage(getPhoneLanguage());
      }
    } catch (error) {
      console.error('[LanguageContext] Error loading language:', error);
      setCurrentLanguage('ko'); // 기본값
    } finally {
      setIsLoading(false);
    }
  };

  const changeLanguage = async (language) => {
    try {
      await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, language);
      setCurrentLanguage(language);
    } catch (error) {
      console.error('[LanguageContext] Error saving language:', error);
    }
  };

  // 알림처럼 화면 밖에서 쓰는 문구도 같은 언어로 맞춘다
  setTextLanguage(currentLanguage);

  // 언어가 정해지기 전에 한국어가 잠깐 보이지 않게 기다린다
  if (isLoading) return null;

  return (
    <LanguageContext.Provider value={{ currentLanguage, changeLanguage, isLoading }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

