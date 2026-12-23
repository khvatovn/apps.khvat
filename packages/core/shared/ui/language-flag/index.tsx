import React from "react";

import { ShortLanguage } from "@nihongo/core/shared/constants/language";
import { Image, ImageSourcePropType, StyleSheet } from "react-native";

import br from "../../assets/flags/br.png";
import cn from "../../assets/flags/cn.png";
import de from "../../assets/flags/de.png";
import es from "../../assets/flags/es.png";
import fr from "../../assets/flags/fr.png";
import hk from "../../assets/flags/hk.png";
import id from "../../assets/flags/id.png";
import it from "../../assets/flags/it.png";
import kr from "../../assets/flags/kr.png";
import mx from "../../assets/flags/mx.png";
import pt from "../../assets/flags/pt.png";
import ru from "../../assets/flags/ru.png";
import tw from "../../assets/flags/tw.png";
import us from "../../assets/flags/us.png";

const FLAGS: Record<ShortLanguage, ImageSourcePropType> = {
  [ShortLanguage.EN]: us,
  [ShortLanguage.RU]: ru,
  [ShortLanguage.DE]: de,
  [ShortLanguage.FR]: fr,
  [ShortLanguage.IT]: it,
  [ShortLanguage.ID]: id,
  [ShortLanguage.ko]: kr,
  [ShortLanguage.ZH_CN]: cn,
  [ShortLanguage.ZH_TW]: tw,
  [ShortLanguage.ZH_HK]: hk,
  [ShortLanguage.PT_BR]: br,
  [ShortLanguage.PT_PT]: pt,
  [ShortLanguage.ES_ES]: es,
  [ShortLanguage.ES_MX]: mx,
};

interface LanguageFlagProps {
  language: ShortLanguage;
}

export const LanguageFlag: React.FC<LanguageFlagProps> = ({ language }) => (
  <Image source={FLAGS[language]} style={styles.flag} />
);

const styles = StyleSheet.create({
  flag: {
    borderRadius: 24,
    width: 24,
    height: 24,
  },
});
