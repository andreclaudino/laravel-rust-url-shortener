{{- define "webapp.secretName" -}}
{{- default (printf "%s-secrets" .Release.Name) .Values.secret.existingSecret -}}
{{- end -}}

{{- define "webapp.labels" -}}
app.kubernetes.io/name: webapp
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: laravel-rust-lab
{{- end -}}

{{- define "webapp.selectorLabels" -}}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
