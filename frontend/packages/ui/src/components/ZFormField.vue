<script setup lang="ts">
withDefaults(defineProps<{
  label: string
  fieldId?: string
  required?: boolean
  hint?: string
  orientation?: 'vertical' | 'horizontal'
}>(), {
  required: false,
  orientation: 'horizontal',
})
</script>

<template>
  <div class="ztx-form-field flex min-w-0 gap-1.5" :class="orientation === 'horizontal' ? 'flex-col max-[760px]:flex-col min-[761px]:flex-row min-[761px]:items-center min-[761px]:gap-3' : 'flex-col'">
    <label
      class="ztx-form-field__label flex items-center gap-1 text-ztx-body font-semibold text-ztx-text-secondary max-[760px]:justify-start max-[760px]:text-left"
      :class="orientation === 'horizontal'
        ? 'min-[761px]:w-28 min-[761px]:shrink-0 min-[761px]:justify-end min-[761px]:text-right after:content-[\':\']'
        : 'justify-start text-left'"
      :for="fieldId"
    >
      <span>{{ label }}</span>
      <span v-if="required" class="text-ztx-danger before:content-['*']" aria-hidden="true"></span>
    </label>
    <div class="min-w-0 flex-1">
      <slot />
      <small v-if="hint" class="ztx-form-field__hint mt-1 block text-ztx-caption text-ztx-muted">{{ hint }}</small>
    </div>
  </div>
</template>
