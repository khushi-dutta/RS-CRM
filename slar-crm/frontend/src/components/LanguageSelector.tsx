import React from 'react';
import { Select } from 'antd';
import { Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { useAuthStore } from '../store/authStore';

const { Option } = Select;

interface Language {
  code: string;
  name: string;
  nativeName: string;
}

const languages: Language[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
];

export const LanguageSelector: React.FC = () => {
  const { i18n } = useTranslation();
  const accessToken = useAuthStore((s) => s.accessToken);

  const handleChange = async (languageCode: string) => {
    await i18n.changeLanguage(languageCode);
    // Save preference to backend if user is logged in
    try {
      if (accessToken) {
        await api.put('/users/me/preferences', { language: languageCode });
      }
    } catch (error) {
      console.error('Failed to save language preference:', error);
    }
  };

  return (
    <Select
      value={i18n.language}
      onChange={handleChange}
      style={{ width: 150 }}
      suffixIcon={<Globe size={16} />}
    >
      {languages.map((lang) => (
        <Option key={lang.code} value={lang.code}>
          {lang.nativeName}
        </Option>
      ))}
    </Select>
  );
};

export default LanguageSelector;
