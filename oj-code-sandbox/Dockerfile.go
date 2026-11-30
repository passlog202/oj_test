ARG GO_RUNNER_BASE
FROM ${GO_RUNNER_BASE}
RUN command -v tar && CGO_ENABLED=0 GOCACHE=/opt/oj-go-cache go build -trimpath std
USER 65532:65532
ENTRYPOINT ["/bin/sh"]
