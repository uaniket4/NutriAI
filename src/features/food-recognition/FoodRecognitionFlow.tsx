import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import { Camera, Check, ImagePlus, Search, Trash2, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, TextInput, View } from 'react-native';

import { AppText, Button, Card, ScalePressable } from '@/components/ui';
import { searchFoodCatalog } from '@/features/food-catalog/food-catalog-service';
import { formatNutritionValue } from '@/features/food-catalog/nutrition-calculator';
import { FoodRecognitionError, recognizeFoods } from '@/features/food-recognition/food-recognition-service';
import {
  choiceBlocksItem,
  detectCompositeGroups,
  impliedChoiceForRole,
  type GroupChoice,
  type GroupRole,
} from '@/features/food-recognition/recognition-groups';
import {
  validateImageAssetMetadata,
  validateJpegBase64,
  type ImageValidationError,
} from '@/features/food-recognition/image-validation';
import type {
  CatalogueFoodCandidate,
  RecognitionReviewItem,
} from '@/features/food-recognition/recognition-schema';
import type { FoodCatalogSearchRow } from '@/features/food-catalog/food-types';
import type { Language } from '@/i18n/language';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

type Props = {
  language: Language;
  visible: boolean;
  onUseFood: (food: FoodCatalogSearchRow, grams: number) => void;
};

type PreparedPhoto = {
  uri: string;
  base64: string;
  requestId: string;
};

type ReviewItemState = RecognitionReviewItem & {
  id: string;
  selectedFoodId: string | null;
  portionText: string;
  confirmedIngredients: string[];
  answers: Record<number, string>;
  matchQuery: string;
  matchResults: CatalogueFoodCandidate[];
  matchError: boolean;
  addedByUser: boolean;
};

function initialPortionText(item: RecognitionReviewItem): string {
  if (!item.portionRange) return '100';
  return String(Math.round((item.portionRange.minGrams + item.portionRange.maxGrams) / 2));
}

function imageErrorMessage(error: ReturnType<typeof validateImageAssetMetadata>, messages: ReturnType<typeof getMessages>['foodRecognition']) {
  if (error === 'too_large') return messages.imageTooLarge;
  if (error === 'unsupported') return messages.imageUnsupported;
  return messages.imageInvalid;
}

function candidateToReviewItem(food: FoodCatalogSearchRow): ReviewItemState {
  return {
    id: Crypto.randomUUID(),
    candidateName: food.display_name,
    category: food.category,
    ingredientCandidates: [],
    preparationMethod: null,
    portionRange: null,
    confidence: 1,
    missingInformation: [],
    clarificationQuestions: [],
    recognitionWarnings: [],
    catalogueMatches: [food],
    selectedFoodId: food.id,
    portionText: '100',
    confirmedIngredients: [],
    answers: {},
    matchQuery: food.display_name,
    matchResults: [food],
    matchError: false,
    addedByUser: true,
  };
}

export function FoodRecognitionFlow({ language, visible, onUseFood }: Props) {
  const colors = useTheme();
  const onAccent = palette.ink;
  const messages = getMessages(language).foodRecognition;
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  const [providerLinkError, setProviderLinkError] = useState(false);
  const [selectingPhoto, setSelectingPhoto] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [processingStage, setProcessingStage] = useState(0);
  const [recognitionError, setRecognitionError] = useState<string | null>(null);
  const [noFoodFound, setNoFoodFound] = useState(false);
  const [items, setItems] = useState<ReviewItemState[]>([]);
  const [searchingItemId, setSearchingItemId] = useState<string | null>(null);
  const [missingFoodQuery, setMissingFoodQuery] = useState('');
  const [missingFoodResults, setMissingFoodResults] = useState<FoodCatalogSearchRow[]>([]);
  const [missingFoodError, setMissingFoodError] = useState(false);
  const [searchingMissingFood, setSearchingMissingFood] = useState(false);
  const [groupChoices, setGroupChoices] = useState<Record<string, GroupChoice>>({});
  const [dismissedGroupIds, setDismissedGroupIds] = useState<string[]>([]);
  // Synchronous guard: `recognizing` state only blocks the next render, so a
  // rapid double-tap could otherwise submit the same requestId twice.
  const recognizeInFlight = useRef(false);

  type GroupInfo = {
    compositeId: string;
    compositeName: string;
    role: GroupRole;
    choice: GroupChoice | undefined;
    blocked: boolean;
  };
  const groupInfoById = new Map<string, GroupInfo>();
  for (const group of detectCompositeGroups(items)) {
    const compositeItem = items[group.compositeIndex];
    if (!compositeItem || dismissedGroupIds.includes(compositeItem.id)) continue;
    const choice = groupChoices[compositeItem.id];
    const memberIds = [compositeItem.id, ...group.componentIndexes.map((index) => items[index]?.id ?? '')];
    memberIds.forEach((memberId, memberPosition) => {
      if (!memberId) return;
      const role: GroupRole = memberPosition === 0 ? 'composite' : 'component';
      groupInfoById.set(memberId, {
        compositeId: compositeItem.id,
        compositeName: compositeItem.candidateName,
        role,
        choice,
        blocked: choiceBlocksItem(choice, role),
      });
    });
  }

  useEffect(() => {
    if (!recognizing) return;
    const slowTimer = setTimeout(() => setProcessingStage(1), 30_000);
    const verySlowTimer = setTimeout(() => setProcessingStage(2), 75_000);
    return () => {
      clearTimeout(slowTimer);
      clearTimeout(verySlowTimer);
    };
  }, [recognizing]);

  const openProviderLink = async (url: string) => {
    setProviderLinkError(false);
    try {
      await Linking.openURL(url);
    } catch {
      setProviderLinkError(true);
    }
  };

  const handleSelectPhoto = async (source: 'camera' | 'gallery') => {
    if (selectingPhoto) return;
    setSelectingPhoto(true);
    setPhotoError(null);
    setRecognitionError(null);
    try {
      let pickerResult: ImagePicker.ImagePickerResult;
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setPhotoError(messages.cameraPermission);
          return;
        }
        pickerResult = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.9,
        });
      } else {
        pickerResult = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.9,
        });
      }

      if (pickerResult.canceled) return;
      const asset = pickerResult.assets[0];
      if (!asset) {
        setPhotoError(messages.imageInvalid);
        return;
      }

      const metadataError = validateImageAssetMetadata({
        uri: asset.uri,
        mimeType: asset.mimeType ?? null,
        fileSize: asset.fileSize ?? null,
        width: asset.width,
        height: asset.height,
      });
      if (metadataError) {
        setPhotoError(imageErrorMessage(metadataError, messages));
        return;
      }

      // Try progressively smaller renders so photos that would exceed the
      // request-size limit are compressed rather than rejected outright.
      const renderAttempts = [
        { maxDimension: 1280, compress: 0.76 },
        { maxDimension: 1024, compress: 0.65 },
        { maxDimension: 768, compress: 0.55 },
      ];
      let prepared: { uri: string; base64?: string } | null = null;
      let preparedError: ImageValidationError | null = null;
      for (const attempt of renderAttempts) {
        const manipulator = ImageManipulator.manipulate(asset.uri);
        if (Math.max(asset.width, asset.height) > attempt.maxDimension) {
          if (asset.width >= asset.height) manipulator.resize({ width: attempt.maxDimension });
          else manipulator.resize({ height: attempt.maxDimension });
        }
        const rendered = await manipulator.renderAsync();
        const candidate = await rendered.saveAsync({
          format: SaveFormat.JPEG,
          compress: attempt.compress,
          base64: true,
        });
        if (!candidate.base64) {
          preparedError = 'invalid';
          continue;
        }
        const candidateError = validateJpegBase64(candidate.base64);
        if (candidateError === null) {
          prepared = candidate;
          preparedError = null;
          break;
        }
        preparedError = candidateError;
      }
      if (!prepared || !prepared.base64) {
        setPhotoError(preparedError === 'too_large' ? messages.imageTooLarge : messages.imageInvalid);
        return;
      }

      setPhoto({ uri: prepared.uri, base64: prepared.base64, requestId: Crypto.randomUUID() });
      setPhotoError(null);
      setConsent(false);
      setAdultConfirmed(false);
      setItems([]);
      setGroupChoices({});
      setDismissedGroupIds([]);
      setMissingFoodQuery('');
      setMissingFoodResults([]);
    } catch {
      setPhotoError(messages.photoSelectionFailed);
    } finally {
      setSelectingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    setPhoto(null);
    setConsent(false);
    setAdultConfirmed(false);
    setItems([]);
    setGroupChoices({});
    setDismissedGroupIds([]);
    setRecognitionError(null);
    setNoFoodFound(false);
    setPhotoError(null);
  };

  const handleRecognize = async () => {
    if (!photo || recognizing || recognizeInFlight.current || !consent || !adultConfirmed) return;
    recognizeInFlight.current = true;
    setRecognizing(true);
    setProcessingStage(0);
    setRecognitionError(null);
    setNoFoodFound(false);
    try {
      const response = await recognizeFoods({
        requestId: photo.requestId,
        imageBase64: photo.base64,
        language,
        privacyConsent: consent,
        adultConfirmed,
      });
      // An empty result means "no food found" — a successful outcome with
      // its own message, not an error and not an outage.
      if (response.items.length === 0) {
        setNoFoodFound(true);
        setItems([]);
        setGroupChoices({});
        setDismissedGroupIds([]);
      } else {
        setItems(response.items.map((item) => ({
          ...item,
          id: Crypto.randomUUID(),
          selectedFoodId: null,
          portionText: initialPortionText(item),
          confirmedIngredients: [],
          answers: {},
          matchQuery: item.candidateName,
          matchResults: item.catalogueMatches,
          matchError: false,
          addedByUser: false,
        })));
        setGroupChoices({});
        setDismissedGroupIds([]);
      }
    } catch (error) {
      if (error instanceof FoodRecognitionError) {
        if (error.code === 'DAILY_LIMIT') setRecognitionError(messages.dailyLimit);
        else if (error.code === 'ATTEMPT_LIMIT') setRecognitionError(messages.attemptLimit);
        else if (error.code === 'INVALID_IMAGE') setRecognitionError(messages.imageTooLarge);
        else if (error.code === 'UNAUTHORIZED') setRecognitionError(messages.signInRequired);
        else if (error.code === 'DUPLICATE_REQUEST') setRecognitionError(messages.duplicateRequest);
        else if (error.code === 'REQUEST_CONFLICT' || error.code === 'RECONCILIATION_REQUIRED') {
          setRecognitionError(messages.duplicateRequest);
        }
        else setRecognitionError(messages.recognitionFailed);
      } else {
        setRecognitionError(messages.recognitionFailed);
      }
    } finally {
      recognizeInFlight.current = false;
      setRecognizing(false);
    }
  };

  const updateItem = (itemId: string, update: (item: ReviewItemState) => ReviewItemState) => {
    setItems((current) => current.map((item) => item.id === itemId ? update(item) : item));
  };

  const handleSearchMatches = async (item: ReviewItemState) => {
    const query = item.matchQuery.trim();
    if (query.length === 0 || searchingItemId) return;
    setSearchingItemId(item.id);
    updateItem(item.id, (current) => ({ ...current, matchError: false }));
    try {
      const matches = await searchFoodCatalog({
        query,
        language,
        limit: 5,
        offset: 0,
      });
      updateItem(item.id, (current) => ({
        ...current,
        catalogueMatches: matches,
        matchResults: matches,
        selectedFoodId: null,
        matchError: false,
      }));
    } catch {
      updateItem(item.id, (current) => ({ ...current, matchError: true }));
    } finally {
      setSearchingItemId(null);
    }
  };

  const handleSearchMissingFood = async () => {
    const query = missingFoodQuery.trim();
    if (query.length === 0 || searchingMissingFood) return;
    setSearchingMissingFood(true);
    setMissingFoodError(false);
    try {
      const results = await searchFoodCatalog({ query, language, limit: 5, offset: 0 });
      setMissingFoodResults(results);
    } catch {
      setMissingFoodError(true);
    } finally {
      setSearchingMissingFood(false);
    }
  };

  const addMissingFood = (food: FoodCatalogSearchRow) => {
    setItems((current) => [...current, candidateToReviewItem(food)]);
    setMissingFoodQuery('');
    setMissingFoodResults([]);
    setMissingFoodError(false);
  };

  const toggleIngredientConfirmation = (itemId: string, ingredientName: string) => {
    updateItem(itemId, (item) => ({
      ...item,
      confirmedIngredients: item.confirmedIngredients.includes(ingredientName)
        ? item.confirmedIngredients.filter((name) => name !== ingredientName)
        : [...item.confirmedIngredients, ingredientName],
    }));
  };

  const selectedFood = (item: ReviewItemState) => (
    item.catalogueMatches.find((food) => food.id === item.selectedFoodId) ?? null
  );

  const handleUseItem = (item: ReviewItemState, food: FoodCatalogSearchRow, grams: number) => {
    const info = groupInfoById.get(item.id);
    if (info) {
      const implied = impliedChoiceForRole(info.role);
      const existing = groupChoices[info.compositeId];
      if (existing && existing !== implied) return;
      if (!existing) {
        setGroupChoices((current) => ({ ...current, [info.compositeId]: implied }));
      }
    }
    onUseFood(food, grams);
  };

  if (!visible) return null;

  return (
    <Card style={styles.container}>
      <View style={styles.titleRow}>
        <View style={styles.titleText}>
          <AppText size={18} weight="bold">{messages.title}</AppText>
          <AppText size={13} muted>{messages.intro}</AppText>
        </View>
        <ImagePlus size={21} color={colors.accent} />
      </View>

      <View style={[styles.privacyNotice, { backgroundColor: colors.accentSoft }]}>
        <AppText size={13} weight="semibold">{messages.privacyHeading}</AppText>
        <AppText size={12}>{messages.privacyNotice}</AppText>
        <View style={styles.providerLinks}>
          <ScalePressable
            accessibilityRole="link"
            onPress={() => void openProviderLink('https://developers.cloudflare.com/workers-ai/platform/data-usage/')}
          >
            <AppText size={12} style={{ color: colors.accentText }}>{messages.providerDataTermsLink}</AppText>
          </ScalePressable>
          <ScalePressable
            accessibilityRole="link"
            onPress={() => void openProviderLink('https://github.com/meta-llama/llama-models/blob/main/models/llama4/LICENSE')}
          >
            <AppText size={12} style={{ color: colors.accentText }}>{messages.modelLicenseLink}</AppText>
          </ScalePressable>
          <ScalePressable
            accessibilityRole="link"
            onPress={() => void openProviderLink('https://github.com/meta-llama/llama-models/blob/main/models/llama4/USE_POLICY.md')}
          >
            <AppText size={12} style={{ color: colors.accentText }}>{messages.modelUsePolicyLink}</AppText>
          </ScalePressable>
        </View>
        {providerLinkError ? (
          <AppText size={12} style={{ color: palette.danger }}>{messages.providerLinkUnavailable}</AppText>
        ) : null}
      </View>

      {!photo ? (
        <View style={styles.photoActions}>
          <Button
            title={selectingPhoto ? messages.preparingPhoto : messages.takePhoto}
            icon={Camera}
            variant="secondary"
            disabled={selectingPhoto}
            onPress={() => void handleSelectPhoto('camera')}
            style={styles.photoButton}
          />
          <Button
            title={messages.choosePhoto}
            icon={ImagePlus}
            variant="secondary"
            disabled={selectingPhoto}
            onPress={() => void handleSelectPhoto('gallery')}
            style={styles.photoButton}
          />
        </View>
      ) : (
        <>
          <View style={styles.previewContainer}>
            <Image
              accessibilityLabel={messages.photoPreview}
              source={{ uri: photo.uri }}
              style={styles.preview}
              resizeMode="cover"
            />
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel={messages.removePhoto}
              onPress={handleRemovePhoto}
              style={[styles.removePhoto, { backgroundColor: colors.surface }]}
            >
              <X size={17} color={colors.text} />
            </ScalePressable>
          </View>
          <View style={styles.photoActions}>
            <Button
              title={messages.retakePhoto}
              icon={Camera}
              variant="secondary"
              disabled={selectingPhoto}
              onPress={() => void handleSelectPhoto('camera')}
              style={styles.photoButton}
            />
            <Button
              title={messages.chooseDifferentPhoto}
              icon={ImagePlus}
              variant="secondary"
              disabled={selectingPhoto}
              onPress={() => void handleSelectPhoto('gallery')}
              style={styles.photoButton}
            />
          </View>
        </>
      )}

      {photoError ? <AppText size={12} style={{ color: palette.danger }}>{photoError}</AppText> : null}
      {photo ? (
        <>
          <ScalePressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent }}
            onPress={() => setConsent((value) => !value)}
            style={styles.consentRow}
          >
            <View style={[styles.checkbox, { borderColor: consent ? colors.accent : colors.border, backgroundColor: consent ? colors.accent : colors.surface }]}>
              {consent ? <Check size={14} color={onAccent} /> : null}
            </View>
            <AppText size={12} style={styles.checkboxText}>{messages.consentCheck}</AppText>
          </ScalePressable>
          <ScalePressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: adultConfirmed }}
            onPress={() => setAdultConfirmed((value) => !value)}
            style={styles.consentRow}
          >
            <View style={[styles.checkbox, { borderColor: adultConfirmed ? colors.accent : colors.border, backgroundColor: adultConfirmed ? colors.accent : colors.surface }]}>
              {adultConfirmed ? <Check size={14} color={onAccent} /> : null}
            </View>
            <AppText size={12} style={styles.checkboxText}>{messages.adultCheck}</AppText>
          </ScalePressable>
          <Button
            title={recognizing ? messages.recognizing : messages.identify}
            disabled={recognizing || !consent || !adultConfirmed}
            onPress={() => void handleRecognize()}
          />
          {recognizing ? (
            <View style={styles.processingRow}>
              <ActivityIndicator size="small" color={colors.accent} />
              <View style={styles.processingText}>
                <AppText size={12} muted>{messages.processing}</AppText>
                {processingStage === 1 ? <AppText size={12} muted>{messages.processingSlow}</AppText> : null}
                {processingStage === 2 ? <AppText size={12} muted>{messages.processingVerySlow}</AppText> : null}
              </View>
            </View>
          ) : null}
          {recognitionError ? <AppText size={12} style={{ color: palette.danger }}>{recognitionError}</AppText> : null}
          {noFoodFound ? <AppText size={12} muted>{messages.noFoodFound}</AppText> : null}
        </>
      ) : null}

      {items.length > 0 ? (
        <View style={styles.reviewSection}>
          <View style={styles.reviewHeading}>
            <AppText size={16} weight="bold">{messages.reviewTitle}</AppText>
            <AppText size={12} muted>{messages.notSaved}</AppText>
          </View>
          {items.map((item) => {
            const chosenFood = selectedFood(item);
            const parsedGrams = Number(item.portionText.trim().replace(',', '.'));
            const validGrams = Number.isFinite(parsedGrams) && parsedGrams > 0 && parsedGrams <= 10000;
            const groupInfo = groupInfoById.get(item.id) ?? null;
            return (
              <View key={item.id} style={[styles.reviewItem, { borderColor: colors.border }]}>
                <View style={styles.itemHeader}>
                  <View style={styles.titleText}>
                    <AppText size={14} weight="semibold">{messages.foodName}</AppText>
                    <TextInput
                      value={item.candidateName}
                      onChangeText={(value) => updateItem(item.id, (current) => ({
                        ...current,
                        candidateName: value,
                        matchQuery: value,
                        selectedFoodId: null,
                        matchResults: [],
                        catalogueMatches: [],
                      }))}
                      accessibilityLabel={messages.foodName}
                      maxLength={120}
                      placeholder={messages.foodName}
                      placeholderTextColor={colors.muted}
                      style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                    />
                  </View>
                  <ScalePressable
                    accessibilityRole="button"
                    accessibilityLabel={messages.removeItem}
                    onPress={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
                    style={styles.removeItem}
                  >
                    <Trash2 size={17} color={palette.danger} />
                  </ScalePressable>
                </View>

                {item.addedByUser ? (
                  <AppText size={12} muted>{messages.userAdded}</AppText>
                ) : item.confidence < 0.55 ? (
                  <AppText size={12} style={{ color: palette.danger }}>
                    {messages.lowConfidence} · {Math.round(item.confidence * 100)}%
                  </AppText>
                ) : (
                  <AppText size={12} muted>
                    {messages.confidence}: {Math.round(item.confidence * 100)}%
                  </AppText>
                )}

                <View style={styles.portionRow}>
                  <View style={styles.portionText}>
                    <AppText size={13} weight="semibold">{messages.portionEstimate}</AppText>
                    <AppText size={12} muted>
                      {item.portionRange
                        ? `${formatNutritionValue(item.portionRange.minGrams, language)}–${formatNutritionValue(item.portionRange.maxGrams, language)} g`
                        : messages.portionUnknown}
                    </AppText>
                  </View>
                  <TextInput
                    value={item.portionText}
                    onChangeText={(value) => updateItem(item.id, (current) => ({ ...current, portionText: value }))}
                    accessibilityLabel={messages.adjustGrams}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    style={[styles.gramsInput, { borderColor: validGrams ? colors.border : palette.danger, color: colors.text }]}
                  />
                </View>

                {item.preparationMethod ? (
                  <AppText size={12} muted>{messages.preparation}: {item.preparationMethod}</AppText>
                ) : null}

                {groupInfo ? (
                  <View style={styles.groupBlock}>
                    {groupInfo.role === 'composite' ? (
                      <>
                        <AppText size={12} weight="semibold" style={{ color: colors.accent }}>{messages.compositeDishBadge}</AppText>
                        <AppText size={12} muted>{messages.compositeGroupNotice.replace('{name}', groupInfo.compositeName)}</AppText>
                        <ScalePressable
                          accessibilityRole="button"
                          onPress={() => setDismissedGroupIds((current) => [...current, groupInfo.compositeId])}
                          hitSlop={8}
                        >
                          <AppText size={12} style={{ color: colors.accent }}>{messages.separateFoodsLink}</AppText>
                        </ScalePressable>
                      </>
                    ) : (
                      <AppText size={12} muted>{messages.partOfComposite.replace('{name}', groupInfo.compositeName)}</AppText>
                    )}
                    {groupInfo.choice ? (
                      <AppText size={12} muted>
                        {groupInfo.blocked
                          ? messages.lockedByCompositeChoice
                          : groupInfo.choice === 'composite'
                            ? messages.savingAsComposite
                            : messages.savingAsComponents}
                      </AppText>
                    ) : null}
                  </View>
                ) : null}

                {item.ingredientCandidates.length > 0 ? (
                  <View style={styles.listBlock}>
                    <AppText size={13} weight="semibold">{messages.ingredients}</AppText>
                    {item.ingredientCandidates.map((ingredient) => {
                      const confirmed = item.confirmedIngredients.includes(ingredient.name);
                      return (
                        <ScalePressable
                          key={`${ingredient.name}-${ingredient.evidence}`}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: confirmed }}
                          onPress={() => toggleIngredientConfirmation(item.id, ingredient.name)}
                          style={styles.ingredientRow}
                        >
                          <View style={[styles.smallCheckbox, { borderColor: confirmed ? colors.accent : colors.border, backgroundColor: confirmed ? colors.accentSoft : colors.surface }]} />
                          <AppText size={12} style={styles.checkboxText}>
                            {ingredient.name} · {ingredient.evidence === 'visually_identified' ? messages.visuallySeen : ingredient.evidence === 'uncertain' ? messages.uncertain : messages.inferred}
                            {confirmed ? ` · ${messages.userConfirmed}` : ''}
                          </AppText>
                        </ScalePressable>
                      );
                    })}
                  </View>
                ) : null}

                {item.clarificationQuestions.length > 0 ? (
                  <View style={styles.listBlock}>
                    <AppText size={13} weight="semibold">{messages.questions}</AppText>
                    {item.clarificationQuestions.map((question, index) => (
                      <View key={`${item.id}-question-${index}`} style={styles.questionBlock}>
                        <AppText size={12}>{question}</AppText>
                        <TextInput
                          value={item.answers[index] ?? ''}
                          onChangeText={(value) => updateItem(item.id, (current) => ({
                            ...current,
                            answers: { ...current.answers, [index]: value },
                          }))}
                          accessibilityLabel={messages.answer}
                          maxLength={180}
                          placeholder={messages.answer}
                          placeholderTextColor={colors.muted}
                          style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                        />
                      </View>
                    ))}
                  </View>
                ) : null}

                {[...item.missingInformation, ...item.recognitionWarnings].length > 0 ? (
                  <View style={styles.listBlock}>
                    <AppText size={13} weight="semibold">{messages.uncertainty}</AppText>
                    {[...item.missingInformation, ...item.recognitionWarnings].map((warning, index) => (
                      <AppText key={`${item.id}-warning-${index}`} size={12} muted>• {warning}</AppText>
                    ))}
                  </View>
                ) : null}

                <View style={styles.matchRow}>
                  <TextInput
                    value={item.matchQuery}
                    onChangeText={(value) => updateItem(item.id, (current) => ({
                      ...current,
                      matchQuery: value,
                      selectedFoodId: null,
                    }))}
                    accessibilityLabel={messages.catalogueSearch}
                    maxLength={80}
                    placeholder={messages.catalogueSearch}
                    placeholderTextColor={colors.muted}
                    style={[styles.input, styles.matchInput, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                  />
                  <ScalePressable
                    accessibilityRole="button"
                    accessibilityLabel={messages.searchMatches}
                    disabled={searchingItemId !== null || item.matchQuery.trim().length === 0}
                    onPress={() => void handleSearchMatches(item)}
                    style={[styles.searchButton, { backgroundColor: colors.accentSoft, opacity: searchingItemId === item.id ? 0.6 : 1 }]}
                  >
                    <Search size={18} color={colors.text} />
                  </ScalePressable>
                </View>
                {item.matchError ? <AppText size={12} style={{ color: palette.danger }}>{messages.catalogueSearchError}</AppText> : null}
                {item.matchResults.length === 0 ? (
                  <AppText size={12} muted>{messages.noCatalogueMatch}</AppText>
                ) : (
                  <View style={styles.matchResults}>
                    {item.matchResults.map((food) => {
                      const selected = item.selectedFoodId === food.id;
                      return (
                        <ScalePressable
                          key={food.id}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => updateItem(item.id, (current) => ({ ...current, selectedFoodId: food.id }))}
                          style={[styles.matchChip, { backgroundColor: selected ? colors.accentSoft : colors.surface, borderColor: selected ? colors.accent : colors.border }]}
                        >
                          <AppText size={12} weight={selected ? 'semibold' : 'regular'}>{food.display_name}</AppText>
                        </ScalePressable>
                      );
                    })}
                  </View>
                )}
                {chosenFood ? (
                  groupInfo?.blocked ? (
                    <AppText size={12} muted style={styles.lockedNote}>{messages.lockedByCompositeChoice}</AppText>
                  ) : (
                    <Button
                      title={messages.reviewNutrition}
                      variant="secondary"
                      disabled={!validGrams}
                      onPress={() => handleUseItem(item, chosenFood, parsedGrams)}
                    />
                  )
                ) : (
                  <AppText size={12} muted>{messages.chooseCatalogueMatch}</AppText>
                )}
              </View>
            );
          })}

          <View style={styles.addMissing}>
            <AppText size={14} weight="semibold">{messages.addMissingFood}</AppText>
            <View style={styles.matchRow}>
              <TextInput
                value={missingFoodQuery}
                onChangeText={setMissingFoodQuery}
                accessibilityLabel={messages.catalogueSearch}
                maxLength={80}
                placeholder={messages.catalogueSearch}
                placeholderTextColor={colors.muted}
                style={[styles.input, styles.matchInput, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              />
              <ScalePressable
                accessibilityRole="button"
                accessibilityLabel={messages.searchMatches}
                disabled={searchingMissingFood || missingFoodQuery.trim().length === 0}
                onPress={() => void handleSearchMissingFood()}
                style={[styles.searchButton, { backgroundColor: colors.accentSoft }]}
              >
                <Search size={18} color={colors.text} />
              </ScalePressable>
            </View>
            {missingFoodError ? <AppText size={12} style={{ color: palette.danger }}>{messages.catalogueSearchError}</AppText> : null}
            {missingFoodResults.map((food) => (
              <ScalePressable
                key={food.id}
                accessibilityRole="button"
                onPress={() => addMissingFood(food)}
                style={[styles.missingFoodResult, { borderColor: colors.border }]}
              >
                <AppText size={13} weight="semibold">{messages.addToReview}: {food.display_name}</AppText>
              </ScalePressable>
            ))}
          </View>
        </View>
      ) : null}

      {photo && items.length === 0 && !recognizing && !noFoodFound ? (
        <AppText size={12} muted>{messages.readyToReview}</AppText>
      ) : null}
      <AppText size={11} muted>{messages.noNutritionFromAi}</AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: 16, gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  titleText: { flex: 1, gap: 4 },
  privacyNotice: { borderRadius: 14, padding: 12, gap: 4 },
  providerLinks: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  photoActions: { flexDirection: 'row', gap: 8 },
  photoButton: { flex: 1, paddingHorizontal: 12 },
  previewContainer: { position: 'relative', alignItems: 'center' },
  preview: { width: '100%', height: 200, borderRadius: 16, backgroundColor: palette.ivory },
  removePhoto: { position: 'absolute', top: 8, right: 8, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  processingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  processingText: { flex: 1 },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 },
  checkbox: { width: 20, height: 20, borderWidth: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  checkboxText: { flex: 1 },
  reviewSection: { gap: 12, marginTop: 4 },
  reviewHeading: { gap: 4 },
  reviewItem: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  itemHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 14 },
  removeItem: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  portionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  portionText: { flex: 1, gap: 4 },
  gramsInput: { width: 96, minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, textAlign: 'center', fontSize: 15 },
  listBlock: { gap: 8 },
  ingredientRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 4 },
  smallCheckbox: { width: 16, height: 16, borderWidth: 1, borderRadius: 4, marginTop: 2 },
  questionBlock: { gap: 8 },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  matchInput: { flex: 1 },
  searchButton: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  matchResults: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  matchChip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  addMissing: { gap: 8, paddingTop: 8 },
  missingFoodResult: { borderWidth: 1, borderRadius: 12, padding: 12 },
  groupBlock: { gap: 6, paddingVertical: 4 },
  lockedNote: { paddingVertical: 8 },
});
